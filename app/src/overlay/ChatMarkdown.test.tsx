import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import ChatMarkdown from "./ChatMarkdown";

describe("safe chat Markdown", () => {
  it("formats emphasis, lists and fenced code", () => {
    const html = renderToStaticMarkup(
      <ChatMarkdown
        text={"**Ready** and *steady*\n- one\n- `two`\n```sh\nrm -rf /\n```"}
      />,
    );
    expect(html).toContain("<strong>Ready</strong>");
    expect(html).toContain("<em>steady</em>");
    expect(html).toContain("<ul><li>one</li><li><code>two</code></li></ul>");
    expect(html).toContain("<pre><code>rm -rf /</code></pre>");
  });
  it("renders HTML, image and command URLs as inert text", () => {
    const html = renderToStaticMarkup(
      <ChatMarkdown
        text={
          '<script>alert(1)</script>\n<img src="https://remote.test/tracker">\n![track](https://remote.test/pixel)\n[run](javascript:alert(1))'
        }
      />,
    );
    expect(html).not.toMatch(/<(script|img|a)[\s>]/);
    expect(html).not.toContain("href=");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("![track](https://remote.test/pixel)");
  });
});
