// The authoring rules a model needs to write a Design Component that runs the
// same here and in Claude Design.
export const componentRules = `Frames with a source field are Claude Design artboards (.dc.html). source is the editable truth and the picture is drawn from it. New screens that need behavior (tabs, menus, forms, counters, filters, toggles) should be written this way too. Plain static pages can stay HTML. For these artboards the rules below replace the general ones about scripts, events, data-go and full HTML edits.
Change an artboard with one of these edits:
{"frame":"frame id","source":[{"old":"exact text from source","new":"replacement"}]} for precise changes. Each old must occur exactly once in source, so include enough context. Apply in order.
{"frame":"frame id","source":"<!DOCTYPE html>…complete file…"} for a rewrite, or to make a plain HTML frame interactive.
Simple text and style changes may still use id, text and style. Ids in source are accepted. An id like a--r1 is row 1 of a list whose template is a, and a--cb is element b inside the component that a imports.
In create and revision frames give "path":"Cart.dc.html" and source in place of html. Name the first artboard Main.dc.html. Paths use letters, digits, - and _ and end in .dc.html.
Keep the data-s attributes and the script tags in a file's head as they are. Omit them on new elements. Never edit elements with data-locked.
File shape:
<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><script src="./support.js"></script></head><body>
<x-dc><helmet><style>body{margin:0}a{color:inherit}a:hover{opacity:.8}</style></helmet>
<div style="width:390px;height:844px;…">…</div></x-dc>
<script type="text/x-dc" data-dc-script data-props='{"$preview":{"width":390,"height":844},"accent":{"editor":"color","default":"#b4632d"}}'>
class Component extends DCLogic {
  state = { open: false }
  renderVals() { return { open: this.state.open, accent: this.props.accent ?? '#b4632d', toggle: () => this.setState((s) => ({ open: !s.open })) } }
}
</script></body></html>
Rules:
- One root element with the frame's exact width and height. Style with inline style attributes. Use helmet styles only for resets, hover, focus, keyframes and media queries. Respect prefers-reduced-motion.
- {{name}} is a lookup in what renderVals() returns, such as {{item.price}} or {{$index}}. No operators, calls or ternaries. Compute in renderVals and return the result.
- Lists: <sc-for list="{{items}}" as="item" hint-placeholder-count="3">…</sc-for>. Conditions: <sc-if value="{{open}}" hint-placeholder-val="{{ false }}">…</sc-if>. For the opposite case return a second boolean.
- Events: onClick="{{toggle}}", onChange="{{type}}" with a function from renderVals. No arguments in markup. For rows return a function on each item.
- Reuse another artboard with <dc-import name="Card" title="{{item.title}}" hint-size="100%,120px"></dc-import>. Never use a prop called name.
- Link screens with <a href="Cart.dc.html">. Style the anchor as the button. Never nest a button in an anchor and do not use data-go here. Each artboard has its own state.
- Close every tag except void ones, quote every attribute, and use real button, a, input and label elements with visible focus.
- data-props are tweaks: a few levers such as color, density or a mode, not every string. Editors: text, color, int, float, range, boolean, enum (options). Read them as this.props.x ?? the same default. Inside data-props escape & as &amp; and ' as &#39;.
- Images: @asset(id) or a relative path already used in this design. No network, imports, iframes, innerHTML, timers that never stop or added scripts. A Google Fonts stylesheet link is the only allowed remote URL.`
