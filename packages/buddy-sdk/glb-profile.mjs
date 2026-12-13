// Keep this restricted offline profile aligned with native packs/glb.rs.
export function inspectGlb(b, png, pixelBudget) {
  const fail = (message = "Invalid or unsupported GLB") => {
    throw Error(message);
  };
  if (
    b.length < 28 ||
    b.readUInt32LE(0) !== 0x46546c67 ||
    b.readUInt32LE(4) !== 2 ||
    b.readUInt32LE(8) !== b.length ||
    b.readUInt32LE(16) !== 0x4e4f534a
  )
    fail();
  const end = 20 + b.readUInt32LE(12);
  if (
    end % 4 ||
    end > b.length - 8 ||
    b.readUInt32LE(end + 4) !== 0x004e4942 ||
    end + 8 + b.readUInt32LE(end) !== b.length
  )
    fail();
  const doc = JSON.parse(b.subarray(20, end).toString()),
    bin = b.subarray(end + 8);
  const scan = (v) => {
    if (v && typeof v === "object")
      for (const [k, x] of Object.entries(v)) {
        if (
          [
            "uri",
            "extensions",
            "extensionsUsed",
            "extensionsRequired",
            "sparse",
            "targets",
            "weights",
          ].includes(k)
        )
          fail("Unsupported GLB " + k);
        scan(x);
      }
    else if (
      typeof v === "number" &&
      (!Number.isFinite(v) || Math.abs(v) > 1e9)
    )
      fail();
  };
  scan(doc);
  const list = (v, k, max) => {
    const a = v[k] ?? [];
    if (!Array.isArray(a) || a.length > max) fail("GLB " + k + " budget/type");
    return a;
  };
  const integer = (v, k) => {
    if (!Number.isSafeInteger(v[k]) || v[k] < 0) fail();
    return v[k];
  };
  const ref = (a, i) => {
    if (!Number.isSafeInteger(i) || i < 0 || i >= a.length)
      fail("GLB reference");
    return a[i];
  };
  if (doc.asset?.version !== "2.0") fail();
  const buffers = list(doc, "buffers", 1);
  if (
    buffers.length !== 1 ||
    integer(buffers[0], "byteLength") > bin.length ||
    bin.length - buffers[0].byteLength > 3
  )
    fail();
  const views = list(doc, "bufferViews", 512).map((v) => {
    const start = v.byteOffset ?? 0,
      len = integer(v, "byteLength");
    if (
      !Number.isSafeInteger(start) ||
      start < 0 ||
      v.buffer !== 0 ||
      !len ||
      start + len > buffers[0].byteLength ||
      v.byteStride !== undefined
    )
      fail("GLB buffer layout");
    return bin.subarray(start, start + len);
  });
  let components = 0;
  const accessors = list(doc, "accessors", 512).map((a) => {
    const view = ref(views, a.bufferView),
      offset = a.byteOffset ?? 0,
      count = integer(a, "count"),
      width = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[a.type],
      size = { 5121: 1, 5123: 2, 5125: 4, 5126: 4 }[a.componentType];
    components += count * width;
    if (
      !size ||
      !width ||
      !count ||
      count > 300000 ||
      components > 2000000 ||
      offset % size ||
      offset < 0 ||
      !Number.isSafeInteger(offset) ||
      offset + count * width * size > view.length ||
      (a.normalized && ![5121, 5123].includes(a.componentType))
    )
      fail("GLB accessor budget/layout");
    const values = [];
    for (let p = offset; p < offset + count * width * size; p += size) {
      const v =
        a.componentType === 5126
          ? view.readFloatLE(p)
          : view.readUIntLE(p, size);
      if (!Number.isFinite(v) || Math.abs(v) > 1e9) fail("Nonfinite GLB data");
      values.push(v);
    }
    return { ...a, width, values };
  });
  let pixels = pixelBudget;
  const images = list(doc, "images", 64);
  for (const i of images) {
    if (i.mimeType !== "image/png") fail("Only embedded PNG textures");
    const { width, height } = png(ref(views, i.bufferView));
    pixels += width * height;
    if (pixels > 8388608) fail("GLB pixel budget");
  }
  const samplers = list(doc, "samplers", 64),
    textures = list(doc, "textures", 64);
  for (const t of textures) {
    ref(images, t.source);
    if (t.sampler !== undefined) ref(samplers, t.sampler);
  }
  const materials = list(doc, "materials", 64);
  const textureRefs = (v) => {
    if (v && typeof v === "object")
      for (const [k, x] of Object.entries(v)) {
        if (k.endsWith("Texture")) ref(textures, x.index);
        textureRefs(x);
      }
  };
  materials.forEach(textureRefs);
  let vertices = 0,
    triangles = 0,
    primitives = 0;
  const meshes = list(doc, "meshes", 64);
  for (const m of meshes)
    for (const p of list(m, "primitives", 64)) {
      if (++primitives > 64 || (p.mode ?? 4) !== 4)
        fail("GLB primitive budget/mode");
      const position = ref(accessors, p.attributes?.POSITION);
      vertices += position.count;
      if (vertices > 100000) fail("GLB vertex budget");
      for (const [k, i] of Object.entries(p.attributes)) {
        const a = ref(accessors, i),
          spec = {
            POSITION: [3, 5126],
            NORMAL: [3, 5126],
            TEXCOORD_0: [2, 5126],
            COLOR_0: [4, 5121, 5123, 5126],
            JOINTS_0: [4, 5121, 5123],
            WEIGHTS_0: [4, 5126],
            TANGENT: [4, 5126],
          }[k];
        if (
          !spec ||
          a.width !== spec[0] ||
          !spec.slice(1).includes(a.componentType) ||
          a.count !== position.count ||
          (a.normalized && k !== "COLOR_0") ||
          (k === "COLOR_0" && a.componentType !== 5126 && !a.normalized)
        )
          fail("GLB attribute");
        if (k === "WEIGHTS_0")
          for (let j = 0; j < a.values.length; j += 4) {
            const v = a.values.slice(j, j + 4);
            if (
              v.some((x) => x < 0 || x > 1) ||
              Math.abs(v.reduce((a, b) => a + b, 0) - 1) > 0.001
            )
              fail("Skin weights");
          }
      }
      let count = position.count;
      if (p.indices !== undefined) {
        const a = ref(accessors, p.indices);
        if (
          a.width !== 1 ||
          a.normalized ||
          ![5121, 5123, 5125].includes(a.componentType) ||
          a.values.some((i) => i >= position.count)
        )
          fail("GLB indices");
        count = a.count;
      }
      triangles += count / 3;
      if (count % 3 || triangles > 100000) fail("GLB triangle budget");
      if (p.material !== undefined) ref(materials, p.material);
    }
  if (!vertices) fail("GLB needs a mesh");
  const nodes = list(doc, "nodes", 256),
    skins = list(doc, "skins", 16);
  let bones = 0;
  for (const s of skins) {
    const joints = list(s, "joints", 128);
    bones += joints.length;
    if (!joints.length || bones > 128 || new Set(joints).size !== joints.length)
      fail("GLB bone budget");
    joints.forEach((i) => ref(nodes, i));
    if (s.skeleton !== undefined) ref(nodes, s.skeleton);
    if (s.inverseBindMatrices !== undefined) {
      const a = ref(accessors, s.inverseBindMatrices);
      if (
        a.width !== 16 ||
        a.componentType !== 5126 ||
        a.count !== joints.length
      )
        fail("Inverse bind matrices");
    }
  }
  const parents = new Set();
  let drawnVertices = 0,
    drawnTriangles = 0,
    draws = 0;
  for (const n of nodes) {
    if (n.mesh !== undefined) {
      const m = ref(meshes, n.mesh);
      for (const p of m.primitives) {
        const count = ref(accessors, p.attributes.POSITION).count;
        drawnVertices += count;
        drawnTriangles +=
          (p.indices === undefined ? count : ref(accessors, p.indices).count) /
          3;
        draws++;
      }
      if (drawnVertices > 100000 || drawnTriangles > 100000 || draws > 64)
        fail("GLB scene instance budget");
      if (n.skin !== undefined) {
        const s = ref(skins, n.skin);
        for (const p of m.primitives) {
          const a = ref(accessors, p.attributes.JOINTS_0);
          ref(accessors, p.attributes.WEIGHTS_0);
          if (a.values.some((i) => i >= s.joints.length))
            fail("Skin joint index");
        }
      }
    }
    for (const [k, len] of [
      ["translation", 3],
      ["rotation", 4],
      ["scale", 3],
      ["matrix", 16],
    ])
      if (
        n[k] !== undefined &&
        (!Array.isArray(n[k]) ||
          n[k].length !== len ||
          n[k].some((x) => typeof x !== "number"))
      )
        fail();
    for (const i of list(n, "children", 256)) {
      ref(nodes, i);
      if (parents.has(i)) fail("Multiple node parents");
      parents.add(i);
    }
  }
  const marks = [];
  function visit(i) {
    if (marks[i] === 1) fail("GLB node cycle");
    if (marks[i] === 2) return;
    marks[i] = 1;
    for (const c of nodes[i].children ?? []) visit(c);
    marks[i] = 2;
  }
  nodes.forEach((_, i) => visit(i));
  const scenes = list(doc, "scenes", 1);
  if (scenes.length !== 1 || (doc.scene ?? 0) !== 0) fail("One scene required");
  const roots = list(scenes[0], "nodes", 256);
  if (new Set(roots).size !== roots.length) fail();
  for (const i of roots) {
    ref(nodes, i);
    if (parents.has(i)) fail();
  }
  let keyframes = 0;
  const names = new Set();
  for (const a of list(doc, "animations", 64)) {
    if (
      typeof a.name !== "string" ||
      !a.name.length ||
      a.name.length > 100 ||
      names.has(a.name)
    )
      fail("Animation name");
    names.add(a.name);
    const samplers = list(a, "samplers", 256);
    for (const c of list(a, "channels", 256)) {
      const s = ref(samplers, c.sampler);
      ref(nodes, c.target.node);
      const width = { translation: 3, scale: 3, rotation: 4 }[c.target.path];
      const input = ref(accessors, s.input),
        output = ref(accessors, s.output);
      keyframes += input.count;
      if (
        !width ||
        !["LINEAR", "STEP"].includes(s.interpolation ?? "LINEAR") ||
        keyframes > 100000 ||
        input.width !== 1 ||
        input.componentType !== 5126 ||
        output.componentType !== 5126 ||
        output.width !== width ||
        input.count !== output.count ||
        input.values[0] < 0 ||
        input.values.at(-1) > 600 ||
        input.values.some((v, i) => i && v <= input.values[i - 1])
      )
        fail("GLB animation accessor/budget");
    }
  }
  return { doc, pixels, names };
}
