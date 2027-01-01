// Bundled into a blank page by scripts/check-claude-design.mjs.
import * as store from '../../src/store'
import * as archive from '../../src/archive'
import * as html from '../../src/html'
import * as source from '../../src/claude-design/source'
import * as host from '../../src/claude-design/host'
import * as exporter from '../../src/claude-design/export'
import * as render from '../../src/claude-design/render'
import * as folder from '../../src/claude-design/folder'
import * as layers from '../../src/layers'
import * as canvas from '../../src/Canvas'
import * as versions from '../../src/versions'
import * as assistant from '../../src/assistant'
import * as chat from '../../src/claude-design/chat'
import * as edits from '../../src/chat-edits'
import * as revision from '../../src/design-revision'

Object.assign(window, {
  S: {
    store,
    archive,
    html,
    source,
    host,
    exporter,
    render,
    folder,
    layers,
    canvas,
    versions,
    assistant,
    chat,
    edits,
    revision,
  },
})
