//! Deliberately small offline glTF 2 profile; no extension decoders or external resources.
use serde_json::Value as V;
fn n(v: &V, key: &str) -> Result<usize, String> {
    v.get(key)
        .and_then(V::as_u64)
        .and_then(|n| usize::try_from(n).ok())
        .ok_or_else(|| format!("Invalid GLB {key}"))
}
fn array<'a>(v: &'a V, key: &str, max: usize) -> Result<&'a [V], String> {
    match v.get(key) {
        None => Ok(&[]),
        Some(V::Array(a)) if a.len() <= max => Ok(a),
        _ => Err(format!("GLB {key} budget/type")),
    }
}
fn scan(v: &V) -> Result<(), String> {
    match v {
        V::Object(o) => {
            for (k, v) in o {
                if [
                    "uri",
                    "extensions",
                    "extensionsRequired",
                    "extensionsUsed",
                    "sparse",
                    "targets",
                    "weights",
                ]
                .contains(&k.as_str())
                {
                    return Err(format!("Unsupported GLB {k}"));
                }
                scan(v)?;
            }
        }
        V::Array(a) => {
            for v in a {
                scan(v)?;
            }
        }
        V::Number(n) if n.as_f64().is_none_or(|n| !n.is_finite() || n.abs() > 1e9) => {
            return Err("Invalid GLB number".into())
        }
        _ => (),
    }
    Ok(())
}
struct Accessor {
    count: usize,
    width: usize,
    component: usize,
    normalized: bool,
    values: Vec<f64>,
}
pub(super) fn validate(bytes: &[u8], pixels: &mut u64) -> Result<Vec<String>, String> {
    let fail = || "Invalid or unsupported GLB".to_string();
    let u32_at = |i: usize| {
        bytes
            .get(i..i + 4)
            .map(|b| u32::from_le_bytes(b.try_into().unwrap()) as usize)
            .ok_or_else(fail)
    };
    if bytes.len() < 28
        || u32_at(0)? != 0x46546c67
        || u32_at(4)? != 2
        || u32_at(8)? != bytes.len()
        || u32_at(16)? != 0x4e4f534a
    {
        return Err(fail());
    }
    let end = 20usize.checked_add(u32_at(12)?).ok_or_else(fail)?;
    if end % 4 != 0
        || end > bytes.len() - 8
        || u32_at(end + 4)? != 0x004e4942
        || end + 8 + u32_at(end)? != bytes.len()
    {
        return Err(fail());
    }
    let doc: V = serde_json::from_slice(&bytes[20..end]).map_err(|e| e.to_string())?;
    scan(&doc)?;
    if doc["asset"]["version"] != "2.0" {
        return Err(fail());
    }
    let bin = &bytes[end + 8..];
    let buffers = array(&doc, "buffers", 1)?;
    if buffers.len() != 1
        || n(&buffers[0], "byteLength")? > bin.len()
        || bin.len() - n(&buffers[0], "byteLength")? > 3
    {
        return Err(fail());
    }
    let binary_len = n(&buffers[0], "byteLength")?;
    let views = array(&doc, "bufferViews", 512)?;
    let mut ranges = Vec::new();
    for v in views {
        let start = v
            .get("byteOffset")
            .map(|_| n(v, "byteOffset"))
            .transpose()?
            .unwrap_or(0);
        let len = n(v, "byteLength")?;
        if n(v, "buffer")? != 0
            || len == 0
            || start.checked_add(len).is_none_or(|e| e > binary_len)
            || v.get("byteStride").is_some()
        {
            return Err("Unsupported GLB buffer view/stride".into());
        }
        ranges.push((start, len));
    }
    let mut accessors = Vec::new();
    let mut total = 0;
    for a in array(&doc, "accessors", 512)? {
        let &(start, len) = ranges.get(n(a, "bufferView")?).ok_or_else(fail)?;
        let offset = a
            .get("byteOffset")
            .map(|_| n(a, "byteOffset"))
            .transpose()?
            .unwrap_or(0);
        let count = n(a, "count")?;
        let component = n(a, "componentType")?;
        let size = match component {
            5121 => 1,
            5123 => 2,
            5125 | 5126 => 4,
            _ => return Err(fail()),
        };
        let width = match a["type"].as_str() {
            Some("SCALAR") => 1,
            Some("VEC2") => 2,
            Some("VEC3") => 3,
            Some("VEC4") => 4,
            Some("MAT4") => 16,
            _ => return Err(fail()),
        };
        if count == 0 || count > 300_000 || offset > len {
            return Err("GLB accessor budget".into());
        }
        total += count * width;
        if count == 0
            || count > 300_000
            || total > 2_000_000
            || offset % size != 0
            || (start + offset) % size != 0
            || offset
                .checked_add(count * width * size)
                .is_none_or(|e| e > len)
            || a.get("normalized").is_some_and(|v| {
                !v.is_boolean() || (v == true && ![5121, 5123].contains(&component))
            })
        {
            return Err("GLB accessor budget/layout".into());
        }
        let mut values = Vec::with_capacity(count * width);
        for b in bin[start + offset..start + offset + count * width * size].chunks_exact(size) {
            let value = match component {
                5121 => b[0] as f64,
                5123 => u16::from_le_bytes(b.try_into().unwrap()) as f64,
                5125 => u32::from_le_bytes(b.try_into().unwrap()) as f64,
                _ => f32::from_le_bytes(b.try_into().unwrap()) as f64,
            };
            if !value.is_finite() || value.abs() > 1e9 {
                return Err("Nonfinite/unbounded GLB data".into());
            }
            values.push(value);
        }
        accessors.push(Accessor {
            count,
            width,
            component,
            normalized: a["normalized"] == true,
            values,
        });
    }
    let acc = |i: usize| accessors.get(i).ok_or_else(fail);
    let images = array(&doc, "images", 64)?;
    for image in images {
        if image["mimeType"] != "image/png" {
            return Err("Only embedded PNG textures supported".into());
        }
        let &(start, len) = ranges.get(n(image, "bufferView")?).ok_or_else(fail)?;
        let (w, h) = super::png_info(&bin[start..start + len])?;
        *pixels += w as u64 * h as u64;
        if *pixels > super::PIXELS {
            return Err("GLB pixel budget".into());
        }
    }
    let samplers = array(&doc, "samplers", 64)?;
    let textures = array(&doc, "textures", 64)?;
    for t in textures {
        if n(t, "source")? >= images.len()
            || t.get("sampler")
                .is_some_and(|_| n(t, "sampler").map_or(true, |i| i >= samplers.len()))
        {
            return Err(fail());
        }
    }
    let materials = array(&doc, "materials", 64)?;
    fn texture_refs(v: &V, limit: usize) -> Result<(), String> {
        if let V::Object(o) = v {
            for (k, v) in o {
                if k.ends_with("Texture") && n(v, "index")? >= limit {
                    return Err("Invalid GLB texture".into());
                }
                texture_refs(v, limit)?;
            }
        }
        Ok(())
    }
    for m in materials {
        texture_refs(m, textures.len())?;
    }
    let meshes = array(&doc, "meshes", 64)?;
    let mut vertices = 0;
    let mut triangles = 0;
    let mut primitives = 0;
    for m in meshes {
        for p in array(m, "primitives", 64)? {
            primitives += 1;
            if primitives > 64 || p.get("mode").is_some_and(|v| v != 4) {
                return Err("GLB primitive budget/mode".into());
            }
            let attrs = p["attributes"].as_object().ok_or_else(fail)?;
            let position = acc(n(&p["attributes"], "POSITION")?)?;
            if position.width != 3 || position.component != 5126 {
                return Err(fail());
            }
            vertices += position.count;
            if vertices > 100_000 {
                return Err("GLB vertex budget".into());
            }
            for (key, value) in attrs {
                let a = acc(value.as_u64().ok_or_else(fail)? as usize)?;
                let (width, types): (usize, &[usize]) = match key.as_str() {
                    "POSITION" | "NORMAL" => (3, &[5126]),
                    "TEXCOORD_0" => (2, &[5126]),
                    "COLOR_0" => (4, &[5121, 5123, 5126]),
                    "JOINTS_0" => (4, &[5121, 5123]),
                    "WEIGHTS_0" | "TANGENT" => (4, &[5126]),
                    _ => return Err("Unsupported GLB attribute".into()),
                };
                if a.width != width
                    || !types.contains(&a.component)
                    || a.count != position.count
                    || (a.normalized && key != "COLOR_0")
                    || (key == "COLOR_0" && a.component != 5126 && !a.normalized)
                {
                    return Err(fail());
                }
                if key == "WEIGHTS_0"
                    && a.values.chunks(4).any(|v| {
                        v.iter().any(|n| *n < 0. || *n > 1.)
                            || (v.iter().sum::<f64>() - 1.).abs() > 0.001
                    })
                {
                    return Err("Invalid skin weights".into());
                }
            }
            let count = if p.get("indices").is_some() {
                let a = acc(n(p, "indices")?)?;
                if a.width != 1
                    || a.normalized
                    || ![5121, 5123, 5125].contains(&a.component)
                    || a.values.iter().any(|i| *i >= position.count as f64)
                {
                    return Err(fail());
                }
                a.count
            } else {
                position.count
            };
            triangles += count / 3;
            if count % 3 != 0
                || triangles > 100_000
                || p.get("material")
                    .is_some_and(|_| n(p, "material").map_or(true, |i| i >= materials.len()))
            {
                return Err("GLB triangles/material".into());
            }
        }
    }
    if vertices == 0 {
        return Err("GLB needs a mesh".into());
    }
    let nodes = array(&doc, "nodes", 256)?;
    let skins = array(&doc, "skins", 16)?;
    let mut bones = 0;
    for skin in skins {
        let joints = array(skin, "joints", 128)?;
        bones += joints.len();
        if joints.is_empty() || bones > 128 {
            return Err("GLB bone budget".into());
        }
        let mut unique = std::collections::HashSet::new();
        for j in joints {
            let i = j.as_u64().ok_or_else(fail)? as usize;
            if i >= nodes.len() || !unique.insert(i) {
                return Err(fail());
            }
        }
        if skin.get("inverseBindMatrices").is_some() {
            let a = acc(n(skin, "inverseBindMatrices")?)?;
            if a.width != 16 || a.component != 5126 || a.count != joints.len() {
                return Err(fail());
            }
        }
        if skin.get("skeleton").is_some() && n(skin, "skeleton")? >= nodes.len() {
            return Err(fail());
        }
    }
    let mut parents = vec![false; nodes.len()];
    let mut drawn_vertices = 0;
    let mut drawn_triangles = 0;
    let mut draws = 0;
    for node in nodes {
        if node.get("mesh").is_some() {
            let mesh = meshes.get(n(node, "mesh")?).ok_or_else(fail)?;
            for p in array(mesh, "primitives", 64)? {
                let count = acc(n(&p["attributes"], "POSITION")?)?.count;
                drawn_vertices += count;
                drawn_triangles += if p.get("indices").is_some() {
                    acc(n(p, "indices")?)?.count / 3
                } else {
                    count / 3
                };
                draws += 1;
            }
            if drawn_vertices > 100_000 || drawn_triangles > 100_000 || draws > 64 {
                return Err("GLB scene instance budget".into());
            }
            if node.get("skin").is_some() {
                let skin = skins.get(n(node, "skin")?).ok_or_else(fail)?;
                let joints = array(skin, "joints", 128)?.len();
                for p in array(mesh, "primitives", 64)? {
                    let a = acc(n(&p["attributes"], "JOINTS_0")?)?;
                    acc(n(&p["attributes"], "WEIGHTS_0")?)?;
                    if a.values.iter().any(|j| *j >= joints as f64) {
                        return Err("Skin joint index out of range".into());
                    }
                }
            }
        }
        for (key, len) in [
            ("translation", 3),
            ("rotation", 4),
            ("scale", 3),
            ("matrix", 16),
        ] {
            if let Some(v) = node.get(key) {
                if v.as_array()
                    .is_none_or(|a| a.len() != len || a.iter().any(|v| v.as_f64().is_none()))
                {
                    return Err(fail());
                }
            }
        }
        for child in array(node, "children", 256)? {
            let i = child.as_u64().ok_or_else(fail)? as usize;
            let seen = parents.get_mut(i).ok_or_else(fail)?;
            if *seen {
                return Err("GLB node has multiple parents".into());
            }
            *seen = true;
        }
    }
    fn visit(i: usize, nodes: &[V], marks: &mut [u8]) -> Result<(), String> {
        if marks[i] == 1 {
            return Err("GLB node cycle".into());
        }
        if marks[i] == 2 {
            return Ok(());
        }
        marks[i] = 1;
        for c in array(&nodes[i], "children", 256)? {
            visit(c.as_u64().unwrap() as usize, nodes, marks)?;
        }
        marks[i] = 2;
        Ok(())
    }
    let mut marks = vec![0; nodes.len()];
    for i in 0..nodes.len() {
        visit(i, nodes, &mut marks)?;
    }
    let scenes = array(&doc, "scenes", 1)?;
    if scenes.len() != 1 || doc.get("scene").is_some_and(|v| v != 0) {
        return Err("GLB requires one scene".into());
    }
    let roots = array(&scenes[0], "nodes", 256)?;
    let mut seen = std::collections::HashSet::new();
    for root in roots {
        let i = root.as_u64().ok_or_else(fail)? as usize;
        if i >= nodes.len() || parents[i] || !seen.insert(i) {
            return Err(fail());
        }
    }
    let mut names = Vec::new();
    let mut keyframes = 0;
    for animation in array(&doc, "animations", 64)? {
        let name = animation["name"]
            .as_str()
            .filter(|s| !s.is_empty() && s.len() <= 100)
            .ok_or_else(fail)?;
        if names.iter().any(|s| s == name) {
            return Err("Duplicate animation name".into());
        }
        names.push(name.to_string());
        let samplers = array(animation, "samplers", 256)?;
        for channel in array(animation, "channels", 256)? {
            let s = samplers.get(n(channel, "sampler")?).ok_or_else(fail)?;
            let target = &channel["target"];
            if n(target, "node")? >= nodes.len() {
                return Err(fail());
            }
            let width = match target["path"].as_str() {
                Some("translation" | "scale") => 3,
                Some("rotation") => 4,
                _ => return Err("Unsupported animation target".into()),
            };
            if s.get("interpolation")
                .is_some_and(|v| v != "LINEAR" && v != "STEP")
            {
                return Err("Unsupported interpolation".into());
            }
            let input = acc(n(s, "input")?)?;
            let output = acc(n(s, "output")?)?;
            keyframes += input.count;
            if keyframes > 100_000
                || input.width != 1
                || input.component != 5126
                || output.component != 5126
                || output.width != width
                || input.count != output.count
                || input.values[0] < 0.
                || *input.values.last().unwrap() > 600.
                || input.values.windows(2).any(|v| v[0] >= v[1])
            {
                return Err("Invalid animation accessor/budget".into());
            }
        }
    }
    Ok(names)
}

#[cfg(test)]
mod tests {
    use super::*;
    const MODEL: &[u8] = include_bytes!("../../../../packages/buddy-sdk/template-glb/buddy.glb");
    fn change(edit: impl FnOnce(&mut V)) -> Vec<u8> {
        let end = 20 + u32::from_le_bytes(MODEL[12..16].try_into().unwrap()) as usize;
        let mut doc: V = serde_json::from_slice(&MODEL[20..end]).unwrap();
        edit(&mut doc);
        let mut json = serde_json::to_vec(&doc).unwrap();
        while !json.len().is_multiple_of(4) {
            json.push(b' ');
        }
        let bin = &MODEL[end + 8..];
        let mut out = Vec::new();
        for n in [
            0x46546c67u32,
            2,
            (28 + json.len() + bin.len()) as u32,
            json.len() as u32,
            0x4e4f534a,
        ] {
            out.extend(n.to_le_bytes());
        }
        out.extend(json);
        out.extend((bin.len() as u32).to_le_bytes());
        out.extend(0x004e4942u32.to_le_bytes());
        out.extend(bin);
        out
    }
    #[test]
    fn reviewed_skinned_model_fits_community_profile() {
        let model = include_bytes!("../../../../assets/buddies/owl/buddy.glb");
        assert_eq!(validate(model, &mut 0).unwrap().len(), 13);
    }
    #[test]
    fn offline_model_and_hostile_resources() {
        assert_eq!(validate(MODEL, &mut 0).unwrap(), vec!["idle"]);
        for bytes in [
            change(|d| d["buffers"][0]["uri"] = "https://invalid.test/x".into()),
            change(|d| d["images"] = serde_json::json!([{"uri":"file:///secret"}])),
            change(|d| d["extensionsUsed"] = serde_json::json!(["KHR_draco_mesh_compression"])),
            change(|d| d["nodes"][0]["children"] = serde_json::json!([0])),
            change(|d| d["accessors"][0]["count"] = u64::MAX.into()),
            change(|d| d["accessors"][0]["byteOffset"] = u64::MAX.into()),
            change(|d| d["meshes"][0]["primitives"][0]["indices"] = 999.into()),
            change(|d| d["animations"][0]["channels"][0]["target"]["node"] = 999.into()),
        ] {
            assert!(validate(&bytes, &mut 0).is_err());
        }
    }
}
