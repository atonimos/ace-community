export type Block =
  | { kind: "title" | "heading" | "section" | "decision"; text: string }
  | { kind: "note"; text: string; label?: string }
  | { kind: "table"; headers: string[]; rows: string[][] };

// Values appear only in text nodes. No client-supplied HTML, styles or links.
const escapeHtml = (s: string) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const escapeMd = (s: string) =>
  escapeHtml(s)
    .replace(/[\\`*_{}\[\]()|#!~]/g, "\\$&")
    .replace(/^([-+]) /, "\\$1 ");
function markdown(b: Block) {
  if (b.kind === "table") {
    const row = (cells: string[]) =>
      "| " + cells.map(escapeMd).join(" | ") + " |";
    return [
      row(b.headers),
      row(b.headers.map(() => "---")),
      ...b.rows.map(row),
    ].join("\n");
  }
  const value = escapeMd(b.text);
  switch (b.kind) {
    case "note":
      return (b.label ? "**" + escapeMd(b.label) + "** · " : "") + value;
    case "decision":
      return "**" + value + "**";
    case "title":
      return "# " + value;
    case "section":
      return "## " + value;
    case "heading":
      return "### " + value;
  }
}
function html(b: Block) {
  if (b.kind === "table") {
    const row = (cells: string[], tag = "td") =>
      "<tr>" +
      cells
        .map((s) => "<" + tag + ">" + escapeHtml(s) + "</" + tag + ">")
        .join("") +
      "</tr>";
    return (
      "<table><thead>" +
      row(b.headers, "th") +
      "</thead><tbody>" +
      b.rows.map((c) => row(c)).join("") +
      "</tbody></table>"
    );
  }
  const value = escapeHtml(b.text);
  if (b.kind === "note")
    return (
      "<p>" +
      (b.label ? "<strong>" + escapeHtml(b.label) + "</strong> · " : "") +
      value +
      "</p>"
    );
  const tag = { title: "h1", section: "h2", heading: "h3", decision: "aside" }[
    b.kind
  ];
  return "<" + tag + ">" + value + "</" + tag + ">";
}
const head = `<!doctype html><html lang="en-GB"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>ACE customer assessment</title>
<style>
@page{size:A4;margin:18mm 17mm 19mm}
body{margin:3rem auto;padding:0 5%;max-width:56rem;font:16px/1.46 Arial,sans-serif;color:#172f43;overflow-wrap:anywhere}
header,h2,strong{color:#00685e}header{font-weight:bold;letter-spacing:.14em;font-size:.8em}
h1,h2,h3{line-height:1.18;break-after:avoid;margin:1.1em 0 .4em}
h1{font-size:2em;margin-top:.45em}h2{font-size:1.55em;border-top:3px solid #1a9987;padding-top:.55em}
h3{font-size:1.12em}p{margin:.5em 0;widows:2;orphans:2}
aside{padding:.85em;background:#daf5ed;border-left:4px solid #007b6e;font-size:1.16em;font-weight:bold}
table{border-collapse:collapse;width:100%;table-layout:fixed;font-size:.91em;margin:1em 0}
th,td{text-align:left;vertical-align:top;padding:.55em}
th{background:#193a50;color:white}tr{break-inside:avoid;background:#f5f8fa}
tr:nth-child(odd){background:#e9f1f4}td:first-child{font-weight:bold;color:#00685e}
@media screen and (min-width:700px),print{
th:first-child:nth-last-child(4){width:36%}
h3+table th:first-child{width:22%}
}
@media print{body{margin:0;padding:0;font-size:10.5pt;line-height:1.32;print-color-adjust:exact}h2:not(:first-of-type){break-before:page;margin-top:0}table{font-size:9.2pt;line-height:1.24}td,th{padding:.4em}}
</style></head><body><header>ATONIMOS &nbsp; / &nbsp; ACE</header>`;
export function render(blocks: Block[], printable = false) {
  return {
    markdown: blocks.map(markdown).join("\n\n") + "\n",
    ...(printable
      ? { html: head + blocks.map(html).join("\n") + "</body></html>" }
      : {}),
  };
}
