# Using Sorolla

[Set up the codebase](README.md) · [Project rights](LICENSE) · [Sources and notices](THIRD_PARTY.md) · [Engineering guide](CONTRIBUTING.md)

Sorolla is a local macOS studio for editable HTML screens, presentations, motion and video. You can draw, edit source, comment, preview and export without connecting a model account.

A new library, workspace or folder opens on **What do you want to make?** Type an idea and press Return. The page also has a blank canvas, an import and, while the library is empty, **Add samples**. **File → Add sample designs** does the same at any time. It adds a **Samples** folder with **Forma**, a six-slide presentation for a listening room, the **Sessions** prototype, **Website**, **Motion** and [Studio loop](docs/images/film-editor.png), a five-second video with an editable title.

The full-screen [start page](docs/images/start.png) opens on a coastal painting that stays in place while you write. A [new side chat](docs/images/blank-chat.png) offers three prompts based on the open design or video. A [design system chat](docs/images/system-chat-empty.png) offers starting points for the palette, typography and buttons. Choose a suggestion to edit it in the composer and send it when you’re ready. Your agent names the conversation in your language during its first successful reply. If it leaves the title out, Sorolla uses the design name or a shortened request. Duplicate titles get a number. You can rename a chat even while the agent is working. Your name takes priority.

Earlier versions added those samples without asking. The first launch of this version removes the ones that were never touched. Any sample with an edit, a comment, a message, a draft or a saved version stays, and so do your designs and folder names. Before that cleanup is saved, the previous library is copied to `studio.before-cleanup.json` beside `studio.json`.

[Studio](docs/images/studio.png) · [Narrow window](docs/images/studio-narrow.png) · [Sidebar](docs/images/sidebar.png) · [Design files](docs/images/design-files.png) · [Slide settings](docs/images/slide-settings.png) · [Device comparison](docs/images/compare-responsive.png) · [Design systems](docs/images/system-library.png) · [Video](docs/images/editor-video.png)

## Run on this Mac

From a fresh checkout, follow the [build instructions](README.md#install-on-macos) first. Quit any earlier instance using your regular library to finish saving work. Open `release/<version>/Sorolla.app` in Finder or run the following command from this folder.

```sh
version=$(node -p "require('./package.json').version")
open "release/$version/Sorolla.app"
```

The local package is ad hoc signed for the build machine’s architecture. For a distributable disk image, follow the [macOS release guide](docs/macos.md). The local package has automatic updates disabled. See [preview services](docs/preview.md) for signed releases. Keep your work in the local library described below. Only one version can access the library at a time. When the legacy starter is active, Sorolla opens an empty **Studio** folder and keeps the original designs, chats and drafts under **Previous work**.

Use `npm run dev` for the separate development library. The [setup guide](README.md#install-on-macos) covers prerequisites and account access.

## Folders and repositories

Open **Limits** at the bottom of the sidebar to see the allowances reported by Codex, Claude and Antigravity. While the sidebar is visible, Sorolla checks connected subscriptions every two minutes and at earlier reported reset times. Checks pause while the window is hidden and catch up when you return. Select **Refresh limits** to check immediately.

Drag providers or use the arrow buttons to put the most useful two first. Those two appear beside Limits. **Reset** restores the original order. Changing this order never changes which account receives a request.

Open a folder’s design system from its sidebar row. You can edit tokens directly or ask in the side chat for changes, including generated icons. Click a generated thumbnail to find it in Assets. Save the system to keep it in the folder.

Create an **Animation** in the same folder as your prototype. Open the prototype and choose **Insert animation** from its design menu to add an editable copy. Later edits to the source stay in the animation file.

The sidebar lists your designs under their folder. A project appears as one folder, or as **project / folder** once it has several. Hover over the name for its path. Folder settings show where designs are saved. Click a folder name to fold it. Sorolla remembers folded folders when you reopen the app. Choose **Recent** above the list to see every design by date. **Settings → Appearance** switches between System, Light and Dark and leaves artwork colors intact.

1. Press **⌘B** for the sidebar. Choose **New project** to create a directory on your Mac or **Open project** (⌘O) to use an existing directory. Each starts with a Main folder. Sorolla saves your work on this Mac by default. Opening a project leaves the directory contents alone.
   - In **Settings → General → Project storage**, turn on **Save a copy in this project** to keep an additional `sorolla.json` in the open project. **Save copies in new projects** changes the default for future links. Turning off copies leaves the last file intact. Earlier `.design/` folders are untouched.
   - The file includes designs, comments, styles and embedded assets. Review it before committing it to Git. Chats, system drafts and generated media files stay in the local library.
   - To restore a removed project from its file, reopen the same directory on the same Mac with the original library. Recovery also works when new file copies are off. Sorolla only loads snapshots it recognizes. A project copy cannot restore chats or replace a full library backup. If you reopen a project and then undo its removal, Sorolla restores the older folder locally so the two copies cannot overwrite each other.
   - Choose **Extract design system** on the start screen or in the folder menu. Review the local scan and press **Send** for the selected agent to build a system. **Save for project** makes it the default for new designs and folders. **Edit project system** updates followers. Use **Folder settings** to override it or return to the project default.
2. Choose **Add folder → New folder** to create a folder. Each folder has its own designs, styles, images, comments and chats. Use **New design** or **⌘N** to create another named tab. Closing a tab keeps the design in its sidebar folder. **Close preview** or closing the last tab gives chat the full width. Click a generated thumbnail to open that design beside the chat, or **Preview** in the header to bring back the active tab. The expand icon on a card shows the original version in full screen. Double-click a tab, design, folder or chat to rename it, or press **F2** in the sidebar. Right-click a row, or choose its **⋯** button, to rename, move or delete it. **Undo** appears for a few seconds after a deletion. **⌘K** searches the active folder for designs, slide and frame text, chats and comments. Open a match to jump to a slide, a layer or a video moment. Switch to **All folders** to search across folders. Search runs locally.
3. Choose **Import design** or **⌘I** to bring a copy of an HTML file or ZIP archive into the current workspace. Use **Reference images** in the toolbar menu for local PNG, JPEG or WebP images. Edit or export a copy without touching the original file. Choose export destinations carefully if saving into a repository.
4. Each design keeps its own chats. Use **New chat** in the design's **⋯** menu or the chat header, or **⇧⌘O**, to start a separate conversation. A count appears beside a design with several chats. Click it to show or hide them. Every chat in a folder uses the current designs, including changes made by other chats. The model can choose to search other conversations in that folder, even for a different design. Try “Find the checkout spacing we agreed on in another chat and use it here” or “What did we decide about Header.tsx?” **⌘J** toggles chat. Drag its right edge to resize it, double-click to reset the width, or focus the divider and use the arrow keys.

## Start a design

Choose **New design** and select **No project** from the folder picker to start a conversation on this Mac. Your draft and attachments stay with you. You can brainstorm, make a design and move it into a folder later.

**New design** asks one question. Type or dictate an idea in English or Spanish, then press Return. You can simply talk: nothing is made, and the space beside the chat stays empty, until you ask for something. The model then picks the format, so asking for a video makes a video. To decide yourself, open **Auto** beside **+** and choose one of the eleven formats or a device frame. If the folder has a design system, its name appears next to it and one click turns it off for this design. The model picker is on the right. Without a connected model, **Connect a model** opens Settings and brings you back to your prompt.

Use **+**, drag and drop, or paste to add images and files. A local Figma .fig file, an HTML page, a ZIP or a .design bundle opens straight away. If you have already typed something, the design opens first and your words are sent as the first request about it. **+** also lists the designs in this folder to work from. **Blank canvas** and **Import a design** need no model. Choose a format first to get a blank design in that format.

The result opens in the editor and the chat continues from your prompt. If a request fails, the prompt and files stay in the chat, ready to send again. Closing New design keeps unsent text until you quit. Nothing goes to a provider until you send.

Each new design starts a fresh conversation. Describe the change you want or select **Attach comments** to work through existing feedback. The first valid result becomes an editable design immediately. Continue in that chat to refine it. Use **⌘Z** to undo and **⇧⌘Z** to restore. A chat is not tied to one type of design. Ask for a video or a poster in the chat of a prototype and it opens in a new tab with the same conversation. While slides or screens are being written, the finished ones appear beside the chat. Switching tabs returns to the last chat for that design. Manual and imported designs also get new chats.

To adapt existing work, choose **New design**, describe the video, and pick a design from the same folder under **+**. The selected model writes an animation based on the reference. Sorolla opens a new video project and renders the scene on this Mac. The original design and chats stay in place. See [Video and audio](#video-and-audio) for offline editing and paid options.

## Import design

Choose [Import a design](docs/images/import-options.png) to open a local copy. Pick a file or drop it in the dashed area. Imports work offline without a model, a Figma account or a plugin. To try it, open [coastal-study.json](docs/examples/coastal-study.json) and double-click “Morning light” to edit the lettering.

| Source | What you can edit |
| --- | --- |
| Local Figma `.fig` up to 32 MiB | Visible top-level frames, text, shapes, supported paths and local image fills. Each frame becomes its own canvas board. |
| [Figma document or nodes JSON](https://developers.figma.com/docs/rest-api/file-endpoints/) up to 16 MiB | [Layers with positions and sizes](docs/images/figma-import.png). JSON can refer to images stored online. Sorolla skips missing files and leaves them offline. |
| SVG up to 3 MiB | Basic shapes, paths and text. Complex symbols or filters stay together in a single sanitized image. |
| PNG, JPEG, GIF, WebP or AVIF up to 24 MiB and 64 megapixels | One image layer. Use **Import a design** for a board or attach the image to a chat as a reference. |

Figma conversion captures a snapshot of the layout. Interactive prototyping, auto-layout rules and component bindings do not carry over. Local fonts, masks, gradients and effects may differ. If Sorolla can read only the thumbnail it labels the result as a preview. For artwork that needs a closer visual match, export a frame as [SVG or PNG](https://developers.figma.com/docs/plugins/api/ExportSettings/). For large files, export up to 48 frames at a time.

Drop the original ZIP on Import design or **New design**, or use **Choose file**. Sorolla validates paths, sizes and checksums, then opens a new local copy. It can identify static pages under nested folders, inline local CSS, load bundled images and fonts, follow relative page links and split deck-stage sections into ordered slides. It also reads supported canvas.json and deck.json manifests and `.dc.html` files.

A Claude Design project keeps its source. Drop its ZIP, its folder or single `.dc.html` files. Edits on the canvas, in chat and in **Design files** change that source. **Preview** runs the design's own logic, and its tweaks appear in the frame settings.

Use a standard unencrypted ZIP with stored or deflated entries, up to 32 MiB compressed, 64 MiB uncompressed, 512 entries, 48 screens and 3 MiB per HTML file. The editor disables scripts, external resources and dynamic bindings. Script-only apps need a static export. Interactive state, charts and custom runtime behavior can require rebuilding. These limits apply equally to files selected through the picker and files dropped onto the editor.

## Edit design files

Open the format menu above the canvas and choose [Design files](docs/images/design-files.png). Each screen, page or slide has an HTML file named by its current export order, starting with `index.html` and `screen-2.html`. These files belong to the Sorolla workspace. Saving updates the design and any linked project snapshot. Source files stay untouched.

- Filter by name, then choose **Source**, Split or **Preview**. Use **⌘F** to search the current source, **⌘G** for the next match and **⇧⌘G** for the previous one.
- **⌘S** or **Save changes** applies the sanitized page. Preserve `data-s` values on commented layers. Unlock layers on the canvas before editing the file. If another edit arrives, copy your draft before choosing **Reload file**.
- **Show on canvas** selects the page. **Attach to chat** adds a reference to the current draft. **Save and attach** applies unsaved edits first. Send the message when ready. Use [Export](#exports-and-limits) for portable HTML with embedded assets.

## Create and reuse a design system

Every folder has a **Design system** entry, even before you create any styles. From the canvas, open the format menu at the top left (for example, **Poster**) and choose **Design system**. Linked project folders share the project system unless they have their own. Open the entry, send a message and switch to another design. The reply continues in the background. Return to the same entry to see the conversation and draft. Chat history and drafts stay in your local library. A restart interrupts active requests and never resends them automatically.

While a model is building a system, click **Save when ready** at the top or press **⌘S**. A successful edit saves to the current destination and closes the editor. Choose **Cancel queued save** to stay and review it first. A follow-up, a stop or an error cancels the pending save so the editor stays open for review.

You can keep typing while the system is being built. Click **Queue** to add another instruction. Each message uses the latest system files. If you leave, reopen the same editor to continue sending waiting messages. **Interrupt & send** stops the current edit and starts the chosen message first.

Choose **Design systems** in the sidebar. The [library](docs/images/system-library.png) opens next to the sidebar with saved systems first. Use **Back** or **Close** to return to the design or draft you left. Click a cover to preview the colors and typography, or use the pencil to edit. Choose **Use in folder** from a saved system’s preview to assign a copy. To start from a template, preview it and choose **Customize template**. It joins your library when you save.

Compare the [ten templates](docs/images/template-lineup.png), from Riviera for travel to Kernel for documentation. Each has light and dark themes, a landing page, one creative piece such as a poster or a menu, Dashboard, Table, Pricing and Settings screens, six components, icons and guidelines. Choose **Use** to add one to a folder as it is, or the pencil to customize it first. In the [preview](docs/images/preview-template.png), click a swatch to copy its value, open **Type scale** to try your own text, or switch themes if the system has more than one.

The [component gallery](docs/images/preview-components.png) shows saved previews and local images. Use the expand arrows to see a component at the full gallery width. In a template, or a system with no components yet, [try the Seaside collection](docs/images/preview-examples.png). Search for a painting, bookmark it, filter by **Saved** or switch between grid and list views. These changes stay in the preview.

To start from scratch, choose **New system**. Describe the brand or product and send. The first reply builds a small complete system with colors, type, spacing, components and guidelines. Keep chatting to change any part: add a dark theme, round the buttons, draw icons, rewrite a component or remove it.

- Valid replies apply right away, and the changed items are marked. **Undo this change** below a reply takes it back. A reply with an unsupported value or unsafe code changes nothing, and your message stays in the composer.
- Choose [Existing designs](docs/images/design-source.png) to sample a folder or a single design. Check the palette, typography and spacing. **Edit styles** opens the sampled styles for local editing. **Add to chat** attaches style values and counts to your next message. You can reopen the attachment to change the selection before sending.
- In a linked project, ask “Extract the design system from this folder” directly in chat. Sorolla scans the current folder when you send a message. The model receives measured styles and relative file names and can request [read-only excerpts](PROVIDERS.md#design-system-assistant). A folder with only local designs can supply their style summary.
- Choose **Code folder** to preview styles from the linked project. **Choose another folder…** opens the picker. In the library or an unlinked folder, **Code folder** opens the picker directly. A folder chosen this way supplies only measured styles and common component patterns. You can also start from a **Claude export** or attach images and files from the paperclip menu.
- [Edit colors, type, spacing and corners](docs/images/design-system-edit.png) directly in the system page. **⌘Z** undoes and **⌘S** saves. Choose **Save system** to make the draft available to designs.
- **Set up by hand** starts from a plain system without a model.

In the library, select a card to preview it or use its pencil to edit it. Its menu has **Use in folder**, **New folder with system**, **Duplicate**, **Export for Claude** and **Delete**. Each folder keeps an independent snapshot, so later library changes leave existing folders and artwork intact.

- Choose **New design**, set the format to **Slides**, keep the design system on and click **Blank slides**. Then choose a slide layout from the arrow beside **+** in the thumbnail rail. **Studio cover** uses editable type and vector artwork. **Key figure** uses the accent for a large editable value. Replace its sample data. Add, duplicate, drag to reorder, or use the arrow and trash controls. Choose **Present** and use arrow keys or Space. Press Escape to return.

- In Folder settings, assign a system, choose **No design system**, or create one for the folder. **Copy to folder** and **Move to folder** preserve existing artwork. Moving clears the source folder’s assignment.
- The palette button above the canvas opens the current folder’s system. **Use for new designs**, in the **More** menu, sets the default for new designs. **Apply to design** or **Apply to deck** updates the current frames together.
- Design chats receive the system’s tokens, guidelines and the [components that match the request](PROVIDERS.md#design-context-and-edits).

The code scanner reads up to 450 files of at most 384 KiB each, with 8 MiB total and directory and entry limits. It skips hidden entries, links, common credential names, dependencies and build outputs. It identifies recurring roles like buttons, fields and cards, along with CSS declarations and common utility classes. Dynamic themes and unresolved variables can require manual adjustments.

### Work with Claude design systems

- Choose **Import**, or drop a ZIP or folder onto the library, to open a design system exported from Claude. **Export for Claude** writes the same layout. Files you did not edit come back byte for byte, including ones Sorolla does not use.
- Component previews are static and isolated. Scripts never run, so a preview that needs React shows a note instead. Its files are kept.
- Font files travel with the system. Designs use them only if the font is installed on your Mac.
- Sorolla also imports its earlier system ZIPs, JSON tokens, CSS, Markdown and SVG files.

Use a standard unencrypted ZIP up to 32 MiB, 64 MiB expanded and 4,096 entries. These limits are separate from [design imports](#import-design).

## Design and review

| Task                    | Controls                                                                                                                                                                                                                                                                                                                |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Select and move         | V, click a real HTML element and drag it. Arrow keys nudge by 1 px, Shift by 10 px. Drag the selection handle to resize.                                                                                                                                                                                                |
| Change words and styles | Double-click a text layer. Click Text or press T to pick a font, size, weight and color. Change selected type directly, or click in the design to add new text.                                                                                                                                                         |
| Canvas notes            | On a freeform canvas, press N or choose Note. Click to place a peach card or drag to set its width. Write a title on the first line, then press Return for the body. Click outside or press ⌘ Return to save. Esc cancels the edit. Drag a card to move it, drag its right handle to resize it, or double-click to edit. Select it to change color, turn it into a heading, duplicate it, or delete it. Notes stay on the canvas and out of frame previews. Use Comments to send feedback.|
| Draw and arrange        | F draws a frame on the canvas or inserts a page in paged modes. P draws a reference sketch for the model. Shift+P opens ink settings. Choose Eraser and click any stroke, or press Backspace to remove the last stroke in pencil mode. Clear removes the current frame’s sketch. The × beside the sketch in chat clears all frames. Sketches stay attached to the design until cleared and are hidden in playback and exported artwork. R opens Shapes. On freeform canvases you can also choose Insert → Shape. Choose a shape and drag to draw it. Drag a frame by its title.|
| Navigate                | Hold Space and drag, or use H. Pinch or use the zoom menu. ⌘0 fits the design. ⌘D duplicates. ⌘Z and ⇧⌘Z undo and redo.                                                                                                                                                                                                 |
| Annotate                | Choose **Comments** in the bottom bar or press C, then click a point. Return sends the comment, Shift+Return adds a line and **Save note** keeps it local. Keep clicking to add more comments. Press Escape to finish. Use the up arrow beside **Comments** to revisit pins or send a selection. Pick another model in the comment to use it for that comment only. |
| Preview                 | ⌘Return enters preview. Use properties to set a screen destination or set a one-based `data-go="2"` attribute in HTML. Navigation follows screen order.                                                                                                                                                                 |
| Save and export         | Changes autosave. ⌘S retries a failed save. ⇧⌘E opens the export picker.                                                                                                                                                                                                                                                |

Websites, prototypes and mobile mockups use linked screens. One-pagers and documents use page controls. Posters and social images use portrait and square presets. Freeform accepts custom dimensions from 100 to 4096 px per side. Motion supports CSS animation playback, scrubbing and loop duration. Slides and documents have thumbnails. All formats share the editor and workspace history.

### Layers

Shift-click or drag a marquee to select several layers on one frame. Right-click for layer actions. **Select layer** lets you reach an obscured object. **⌘G** groups a selection, **⇧⌘G** ungroups and double-click steps inside a group. **⇧⌘L** locks or unlocks. A lock on the canvas offers another way to unlock. **⌘[** and **⌘]** move a layer through its siblings. Add Shift to move all the way to the back or front.

Copy and paste layers with **⌘C** and **⌘V** inside Sorolla. Paste preserves measured placement and common appearance across slides. Inherited styles and asset references can differ between designs or workspaces. Group membership stays in the design without adding layout wrappers. CSS stacking contexts and clipping still constrain layer order. Locks protect against direct edits and targeted model changes. A document-wide change such as a new theme can still affect appearance.

### Precision editing

Choose **Align** in the top toolbar to open **Alignment & spacing**. **Guides** and **Gaps** start on for all pages. The panel shows how far layers are out of alignment and the range of uneven gaps in pixels. Select **Only differences** to isolate offsets and uneven gaps, or change the scope to the current page. **Add to chat** adds a reviewable request and one Alignment.txt with positions, layer IDs and gaps. Repeating the action replaces its attachment. Measurements are bounded to 160 visible layers per frame.

Drag an element or a frame to show nearby edges, centers and spacing guides. Hold **⌘** while dragging to bypass snapping. Use **⌥** for distance measurements. **Settings → Canvas** controls smart guides, grid intervals and comment pins. Select an element and click the ruler to check its size and nearby gaps. Hover over **Fix** to preview a move, then click to apply it. Measurements are in design pixels, independent of canvas zoom. Align or distribute comparable items and use **⌘Z** to undo.

**Ask about spacing** sends the current measurements directly. Changes from this action can affect only positioning styles on the measured elements in the same frame. Check spacing again after the edit, or choose **Undo**. Unsent drafts and unrelated attachments stay out of this request.

Open the [design menu](docs/images/design-menu.png) above the canvas to see the current frame and its size. Use the arrows to step through frames or click the counter to jump to one by name. **Frame settings** lets you rename or resize it. **Delete…** shows which frame or entire design you’re about to remove. Press **Esc** to go back.

Click **Unslop** in the [toolbar](docs/images/toolbar.png) or, in a narrow window, the [design menu](docs/images/toolbar-slides-menu.png). Your selected model uses Felipe Basurto’s [Unslop UI 2.0.0](src/skills/unslop-ui/SKILL.md) and its references to check the active design for filler copy, visual clutter and confusing interactions. It can apply fixes immediately, explain what it kept and flag items for review. Review changes on the canvas and use **Undo** in chat or **⌘Z** on the canvas to revert them.

The skill comes with Sorolla. Each click uses one model request with your chat history setting and the folder’s shared styles. Your unsent draft and its attachments stay in the composer.

### Present and preview

Choose Slides → Slide settings to rename the selected slide, set its width and height or open **Slide styles**. [Resize all slides](docs/images/slide-settings.png) applies Widescreen, Full HD, Classic or 16:10 to the deck. If most slides share one size and the selected slide differs, **Match other slides** repairs that slide. Check the layout after resizing. **Present from start** begins with slide one.

**Present** fits the selected slide to the display. Click or press Right or Space to advance. Left and Shift+Space go back. Home and End go to the first and last slides. Type a slide number and Return to jump. **G** or the counter opens the navigator. Move the pointer to reveal controls. Escape dismisses the navigator, then exits to the editor. Linked prototypes retain their own interactive controls. If a separate macOS fullscreen Space is unavailable, the app uses the current Space or shows an in-window preview.

### App previews, animation and history

Use **Interact with design** above a screen to test links and controls in place. Press Escape or the stop button to edit again. **Open fullscreen prototype** follows the screen currently in play. Use the arrow buttons or press G to browse screens.

New [prototypes](docs/images/prototype-plain.png) open as plain linked screens. Mockups start with a phone frame. Existing designs retain their saved settings. To clear an existing prototype, use the screen size menu in the top bar and choose **All screens · No frames**. On a prototype, mockup, website or freeform design, use [Device & sizes](docs/images/device-options.png) to choose an iPhone, notched iPhone, iPad, MacBook or no frame for the selected screen. Keep the existing size, use the device size, rotate or set custom dimensions. **Auto-frame all screens** picks hardware by size. You can also apply one frame style to matching phones, tablets or laptops. Bulk changes preserve screen dimensions. The hardware is an editor overlay. Removing a device with Restore size brings back the original dimensions, including after switching devices or reopening the app. A manual resize takes precedence. Slides have separate page controls and never use device sizing.

Choose **Compare sizes** for three live views of one source. Start with iPhones, iPads, [MacBooks](docs/images/compare-macbooks.png) or [a phone, tablet and laptop](docs/images/compare-responsive.png). Each column offers the original screen and 13 presets across the three device families. Sorolla remembers each page’s choices while comparison stays open.

Pinch over a device or hold **⌘** while scrolling to zoom around the pointer. The **−** and **+** controls also let you zoom out beyond **Fit** or in for detail. Drag the background to pan. Click the percentage for actual size or press **⌘0** to fit all three devices. Zoom leaves the device dimensions and the design untouched. Scroll inside a device to move through the page. **Sync scroll** links scroll progress across devices. **Edit** returns to the canvas.

Choose Ask to review to draft a responsive layout check. Edit the message and send while the comparison is open. Sorolla measures the live views when you send, even if you wrote the request yourself. The model gets a bounded sample of layer positions, text wrapping, overflow, scroll positions and device insets alongside the editable source. The comparison never sends a screenshot or copies text you typed into a preview form. Applying a change updates every width together. These are Chromium viewports with device overlays. Check platform-specific behavior on the target hardware.

Select an unlocked layer, open its properties in the [top bar](docs/images/toolbar-context.png), and choose **Layer effects** to set timing, movement and repeats. Try it in place, scrub a Motion scene, or preview a screen. Animation playback honors reduced motion. Double-clicking a slide thumbnail starts presentation. The app header makes room for macOS window controls again on leaving full screen.

Open Version history above a frame or in the selection menu. Name a checkpoint or compare earlier edits. Restore a whole frame or just a matching unlocked element, then undo if needed. History starts with edits made in this version. Rapid typing is combined. The library keeps up to 32 entries per frame and 240 per folder, with about 12 MiB of history space per folder. Oversized entries may be skipped.

## Comment queue

A check on a pin means the model answered. Hover to preview its reply or open the pin to read the thread and send a follow-up. **Save draft** keeps a follow-up local. **Resolve** removes the pin and its thread from the canvas.

With **Automatic comments** enabled, Return sends a new pin to the current chat. You can keep placing comments while a reply is in progress. Sorolla groups waiting [design comments](docs/images/comment-queue.png) for the next turn in submission order, up to 24 per turn. Video comments run one at a time against the latest take. Each turn uses the latest saved design and leaves unsent chat drafts alone.

Use the arrows to reorder notes or messages in their group. Click a [waiting message](docs/images/waiting-messages.png) to [edit it in place](docs/images/editing-messages.png). Saving keeps its position and leaves the queue paused until you resume. Remove an item individually or confirm **Clear** to remove a group. Changing chats, accounts or targets can pause delivery. Return to the original chat and check the reason before you resume. On restart, saved pins remain available and pending requests stay unsent.

## Video and audio

[Editor](docs/images/editor-video.png) · [Dark appearance](docs/images/editor-video-dark.png) · [Compact layout](docs/images/editor-video-narrow.png)

Choose **Open clip** on a finished video in chat or **Preview video full screen** in the editor to play it with timed text and the current mix. In full screen, Space pauses or resumes. Left and right jump five seconds, or one second with Shift. Up and down change preview volume, M mutes the preview and Escape returns to the editor. Preview volume leaves the exported mix unchanged.

**From main chat**, try “Make an eight-second video from this deck with animated headlines.” The selected model writes a script-free HTML and CSS animation. A valid response starts a [local render](docs/images/video-rendering.png) automatically in a video project. The model turn uses your chosen account. Rendering the MP4 runs on this Mac without ElevenLabs credits.

**From Motion**, choose **Motion → Render MP4** to render an existing scene without a model call. In chat, describe the sound alongside the visuals. The model can write layered music and sound effects in the same response. Sorolla synthesizes them locally and embeds the resulting AAC track in the MP4. Editing a take retains its score. Standalone Motion scenes render silently. Both paths produce an H.264 clip at 24 fps, 1–30 seconds, up to 1920 × 1080 landscape or 1080 × 1920 portrait. Use **Edit scene** on a local render card to open the source in Motion. Render again for another take. Same-duration revisions of a local animation carry over timed text and audio layers.

1. Choose **New design**, set the format to **Video** and click **Blank video** to start offline. Import MP4, MOV, M4V, WAV, M4A or MP3 locally. Open the filename menu at the top left to switch clips or start another video. A video project has its own chats.
2. Click the picture to pause and open the [comment box](docs/images/film-comment.png) at that exact point. You can also press C or choose **Comment**. **Save note** stores it locally. **Send comment** shares the exact time, location and text with the selected model, plus a matching still for image-capable routes. With automatic comments on, Return sends a new note. Click a timeline marker or the time in chat to revisit it. Resolve it from the card.
3. Press Space or click the center Play button. Use the left and right arrows to step by 1/30 second, or hold Shift to step by a second. Choose **Trim** to select from the current time to the end. At the start it selects the whole clip. Drag across the [filmstrip or waveform](docs/images/film-selection.png), adjust the ends, or use I and O to mark a range. **Cut** removes the selection and **Keep** trims to it. Both save a new take. **⌘Z** and **⇧⌘Z** switch between takes. Use **Attach frame** or **Attach range** to add timing, available sound measurements and up to three stills to a chat draft. The source movie and audio stay on this Mac. The waveform falls back to a ruler for silence, unsupported decoding or clips over 150 seconds or 60 MiB.
4. **Audio** adds an imported file or existing voiceover, music or effect. **Generate audio** puts the playhead time or selected range in your chat draft. Describe the sound and send when ready. Select a track to open its controls. Move the track, trim its source, change the length, mute, solo or adjust the level. Add up to eight separate tracks. The original soundtrack stays mixed. For separate control, import the original stems or generate each part independently.
5. Use [**Text**](docs/images/editor-video-captions.png) to time and position up to 24 editable text layers. You can also ask in chat to adjust the timeline. Valid changes appear immediately and can be undone or redone in chat. Changing the clip or its layers invalidates an outdated reply. **Export** renders the titles and mix into a new file. Choose MP4, MOV, GIF or audio only, then the encoding, resolution, quality, frame rate and sound. The sheet shows the final dimensions and an approximate file size, except for GIF. An export can continue while the sheet is closed. Select a new file name. The editable layers remain in Sorolla. Choose **Save source MP4** in the filename menu to save the unedited take or its playback copy.
6. The local import limit is 300 MiB. Sorolla keeps compatible small sources byte-for-byte and prepares playback copies of up to 60 MiB when needed. A copy may have lower resolution or bitrate. Original files stay intact. Inserting a clip into a regular design has a separate rendered frame budget.

### Ask for a video edit

Try “Make the orange casing cobalt blue throughout the clip. Keep the drivers black and the dial silver.” The selected model can specify cuts, trims and color changes. Sorolla validates those instructions and renders a [new MP4](docs/images/film-blue.png) locally. The original remains available in the filename menu. Surviving comments, text and audio layers follow their new times. Export the edited take to include your titles and mix.

Recoloring works best when the subject has a distinct color. It matches hue across the image or within a fixed rectangle and time range. It cannot track a particular object independently of other pixels of the same hue. A new take must fit within 60 MiB. A long clip may be recompressed or fail to fit.

### Generate media

Ask for an image in chat. Your chat model writes the brief and the image model selected in **Settings → Connectors → Media** starts automatically. This includes follow-ups like “Another one in blue.” Codex uses your ChatGPT allowance. OpenAI API and ElevenLabs can charge per request. Turn off **Generate images automatically** to review each request before it runs. Standalone images appear in chat with **Save** and **Insert**. When the request includes placement, the chat model gets a second turn to fit the artwork into the design. Vision models receive the generated image and a preview of the target frame when available. Further replies can use the latest artwork as an editing reference. You can undo the layout change in chat. Use **⌘⇧M** to write a brief yourself. Jobs run one at a time. Interrupted jobs require review on reopening.

Poster videos use the artwork from the moment you send the request. You can leave comments during generation. If the artwork changes, the video opens separately and keeps the original version labeled in chat.

Choose **Draft video prompt** in the design menu to add a video brief above your existing draft. To start from a picture, select it and choose [Animate selected image](docs/images/image-to-video.png). Sorolla attaches the image and its source frame in the same chat. Edit the brief and select **Send** to start generation. The video opens in its own tab.

**ElevenLabs audio, image and video generation are model-driven.** Connect one ElevenLabs API key in **Settings → Connectors → Media** (or directly inside chat when the model asks you to set it up). Ask in chat for a voiceover, sound effect, music track, or an ElevenLabs/Veo video and confirm on the inline card. **Check status** rechecks a known remote job without creating a second paid request. Stopping polling cannot reverse an accepted charge.

When ElevenLabs is connected, coding agents launched from **Implement in project** also receive Sorolla's built-in ElevenLabs MCP server automatically (voiceover, voices, sound effects, music, images, video, transcription and audio isolation). Imported footage and externally generated movies have no editable Motion source. See [provider requirements](PROVIDERS.md#media-generation).

## Ask a model

Open **Settings → Models** from the sidebar or press **⌘,**. Settings floats over the current screen. Choose **Done** or press Escape to return to your draft. Choose **Install & sign in** or **Connect** and follow the browser or Terminal prompts. Select a connected provider to open its [accounts](docs/images/connect-add-account.png) and limits. Choose **Add account** to sign in with another one, or **Switch** to use an account you already added. Sorolla shows the email or username when the tool reports one. **Refresh** rechecks cached status. **Disconnect**, beside the checked account, stops Sorolla from using it and leaves the provider’s login in place. See [provider setup, account checks and billing](PROVIDERS.md).

With multiple Claude Code, Codex or Antigravity accounts, **Switch accounts at the usage limit** is on by default for each provider. If that provider reports an exhausted allowance before a reply starts, Sorolla retries the same message and attachments with its next connected account. A successful retry selects that account for future requests. Turn this off to keep work on a particular account.

- Codex uses ChatGPT sign-in, Claude uses a Claude Code account, and Gemini uses Google Antigravity. OpenAI, Anthropic and Gemini API providers require a separate key and explicit choice. GitHub Copilot, OpenCode and Mistral Vibe have their own account and usage rules. A signed-in account does not guarantee remaining plan usage. Provider credits and overage settings still apply. Sorolla never switches to a metered API automatically.
- Response options next to the model let you choose supported thinking levels and opt into Codex Fast on eligible models. Fast can use more allowance or credits. Gemini subscription models encode effort in the model variant. Claude Fast is disabled to avoid automatically selecting extra-credit usage.
- In a design chat, choose **Chat tools → Subagents** or type “Ask Claude to review the opening slide.” For parallel reviews, try `/agent Claude,Codex Check the typography and contrast`. Check the selected harnesses above the message and remove any with ×. Each request uses one planning call, one call per selected harness and one final lead call. Provider usage and credits apply. Workers receive the task, selection and active design markup available to the chat. The lead keeps the conversation and attachments, combines reports and applies one validated response. Expand each worker to see its assignment, shared reasoning summary, actions and report. Open **Agents** in the chat header to see every worker in this conversation. Select a row to jump to its activity, or click the square beside it to stop just that worker. **Stop** in the composer cancels the group.
- [Activity](docs/images/activity.png) shows local design preparation, provider-reported phases, elapsed time, recognized tool requests and available token counts. For streamed replies it can count the slides, frames or edits actually received so far. Click the activity summary to review completed steps. File and command tools stay restricted. A provider may omit model, usage or intermediate events. When the provider shares a summary of its reasoning, it appears under the activity line while the model works and stays there, folded, afterwards. An optional title from the first reply names the chat. You can rename it at any time.
- General messages address the whole design. Switching slides or selecting a layer never adds a target to the next message. Use **Attach → Attach selection** or select layers and use **Ask** on the toolbar to attach those layers once. Removing the chip leaves the canvas selection intact. Use **Attach → From workspace → Designs and slides** to specify one slide. Pins and spacing checks still send their explicit targets.
- Settings → General lets you add custom instructions for design chats across workspaces, choose how much message history to include, set Enter or Command + Enter to send, and control comment submission and activity. **Latest message only** excludes earlier conversation messages and any previous unapproved draft. The local transcript stays intact. The workspace designs and any custom instructions are still included.
- Hover over a message to copy its text. To revisit earlier artwork, use **Version history**.
- To revise an existing design, try “Move the studio tour before pricing and add a Q&A slide at the end.” The model can rewrite, rename, resize, insert, remove or reorder pages in the active design. Sorolla checks the entire revision before applying it as one undoable change. Locked or partially supplied pages cannot be rewritten. Resolve a page’s comments before requesting its removal. Retained prototype links follow their original destinations after a reorder.
- While a design reply is running, press Return or click [Queue](docs/images/queue-regular.png). You can keep typing and attach different files to each message. Up to 24 messages can wait in each chat. Messages and design comments run in order, even while you work in another chat.
- To respond immediately, check the action beside **Queue**. [Steer](docs/images/queue-live.png) adds text to the current reply when Claude Code or GitHub Copilot accepts live input. **Interrupt & send** stops the current reply and starts a new turn. Sorolla uses this action for Codex and for messages with files. Press ⌘Return for the displayed action. If ⌘Return is your usual send shortcut, it queues instead and ⇧⌘Return takes the immediate action.
- Stop or a failed reply pauses the queue. You can also pause, edit, reorder, resume or remove waiting messages above the composer. If the account, model or selection changes, return to the original context before resuming. After a restart, [Recovered drafts](docs/images/recovered-messages.png) keeps waiting text for review. Choose **Restore** with an empty composer and check the account and target before sending. Reattach files or selections yourself. If delivery was uncertain, check the last response before choosing **Retry**.
- Request a change or an entire design. Valid edits take effect automatically. Use the comparison in chat to inspect them, then **Undo** or **Redo**. A batch that would overwrite newer work, orphan a pin or affect another design outside the explicit targets is skipped. A reply still belongs to the original folder and chat if you navigate away. Stop cancels a running request and restores the draft when possible.
- A turn includes the chosen chat history, bounded workspace markup, style values, asset references and explicit attachments. A local search can add up to four same-folder design summaries, with a combined budget under 7,900 UTF-8 bytes. The summaries use design names, relevant visible copy, type, colors and clip metadata. In a linked project, [design chat](PROVIDERS.md#design-context-and-edits) can share relative file names, excerpts and image previews. [Design system chat](PROVIDERS.md#design-system-assistant) can also share project excerpts. Review sensitive folders before sending. Account checks may contact the vendor.
- **Settings → General → Let models search chats in this folder** lets a model request short excerpts from completed design and coding conversations. It’s on by default with **Recent messages**. Only a search sends excerpts to the model. The design chat activity list shows when it searches. Turn the setting off to disable searches, or choose **Latest message only** to disable both search and recent history. Folders stay separate even when they share a linked project. **No project** chats stay separate too.
- To move a design with its chats, media and version history, drag it onto another folder, or choose **Move to folder…** in its **⋯** menu. To move only a chat, choose **Show chats** on its design, then do the same with the chat. Finish or stop an active reply and clear any waiting messages first. Moving retains the transcript, draft, provider and model. The source keeps its designs and comments and receives an empty chat if needed. Old proposals are read-only. Moving sends no prompt. Your next message can include earlier conversation text as history, with design context and active references from the destination only.

### Favorite models

The [model picker](docs/images/model-picker.png) opens on your current model, favorites and recently used models. Search across connected providers to find other options. Click a star to save a model with its current settings. You can rename, reorder or remove favorites and keep several configurations of the same model. Disconnected favorites return when you reconnect.

During a reply, the active model is locked. [Switching models in an existing chat](docs/images/switch-model.png) can invalidate cached context and use more tokens. Sorolla asks before switching. [Fable](docs/images/fable-search.png) may use Claude credits and requires an explicit choice in each chat.

Use **⌃⌘1** through **⌃⌘9** to choose favorites, **⇧⌘/** to cycle effort and **⌃⌘E** to toggle Fast where supported. These shortcuts apply while chat is open. **Use for new chats** sets the default for new chats and design briefs. Existing chats keep their own configuration. Change the default in **Settings → Models**. API providers, Copilot, OpenCode and Mistral Vibe require an explicit choice in each chat.

## Attach files and speak

The paperclip in the [composer](docs/images/composer.png) opens the attachment menu. Add files, use a reference image or select a specific frame or slide from another design in the same workspace. You can also drop files on the chat or paste a screenshot. Remove a chip with × before sending. Select several comments separately. See Provider settings for the disclosure about shared context.

- Attach up to four files or frames. PNG, JPEG and WebP files up to 8 MiB are resized to a maximum 1536 px edge and re-encoded. The resized copy enters the workspace library on send. Codex, Claude and supported API routes receive explicit image previews on that turn. Google Antigravity, Copilot, OpenCode and Mistral Vibe receive palette, dimensions and reference details. Image support also depends on the selected model. Other workspace images stay local unless you attach them.
- Use selectable-text PDFs up to 8 MiB and 256 pages, Markdown, plain text, CSV, TSV, JSON, CSS, HTML or YAML. The local reader allows 40,000 characters per document and 80,000 total. A PDF contributes extracted text. Scans require prior OCR. File contents are attached to a single turn. Unsent drafts and their file attachments are saved locally. When moving a chat, linked frame and library references are detached and unsent uploaded files travel with the draft.
- Press the microphone to dictate, then choose the checkmark to add the transcript to the draft. Escape cancels. Use **Chat tools → Transcribe audio** for a local recording and **Chat tools → Voice language** for English, Spanish or the system language. Speech processing uses installed Apple models. Only the editable transcript is used for chat. See [Voice input](VOICE.md) for permissions and limits.

## Exports and limits

| Format                | Output                                                                                                                                                                                                |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| HTML                  | Standalone current frame with embedded local images, audio and video                                                                                                                                  |
| ZIP                   | Linked, self-contained HTML pages. Extract the archive and open its entry page.                                                                                                                       |
| PNG                   | Current frame at design size                                                                                                                                                                          |
| PDF                   | One page per frame with browser-rendered text                                                                                                                                                         |
| PowerPoint            | One slide per frame. Simple text lines are editable. Artwork and complex styled text may be flattened. Install the same fonts on the viewing computer for closest results.                            |
| WebM                  | Current Motion scene, 24 fps VP8, silent                                                                                                                                                              |
| MP4                   | **Render MP4** turns a Motion scene into a clip. **Export** in the video editor saves the current video with its timed titles and audio mix as H.264 or HEVC.                                         |
| MOV, GIF, M4A and WAV | **Export** in the video editor also writes ProRes 422, HEVC or H.264 in MOV, a looping GIF, or the audio mix alone. Pictures are never enlarged. A GIF is limited by its length, size and frame rate. |

HTML import accepts one static file up to 3 MiB. Reference images can be up to 8 MiB each. Embedded assets have a 40 MiB budget per rendered frame. Include CSS directly and use local assets. Imported and generated content is sanitized, displayed in script-disabled frames and restricted by a content security policy. The desktop bridge is limited to the main app document. The editor blocks remote assets, scripts and arbitrary page navigation. The one exception is the logic of a Claude Design artboard, which runs in a separate sandbox with no network and no access to the app. Standalone exports omit editor controls, pins and chat history.

This version focuses on local editable screens, decks and documents. It does not import editable Office decks, run JavaScript apps other than Claude Design artboards, provide live component synchronization, edit 3D geometry, publish designs, integrate Canva or provide real-time collaboration. AI creation currently supports up to 32 frames per design, a single motion scene, bounded HTML and a 400,000-character prompt. Large workspaces prioritize selected frames.

### Hand off a design

Use **Export → HTML bundle · ZIP** for an offline copy without signing in.

In design chat, ask “Open a PR with these changes” or “Start a coding session for this design.” The model can open a separate coding chat and start the same connected agent on a new Git worktree. This uses all current frames and keeps **Full access** off by default. If there is no linked repository, choose one in the coding chat. The agent starts in the linked folder inside the worktree, including when you linked a website subfolder. It receives named frames and their dimensions. With chat history enabled, it also receives up to five recent requests that led to applied changes in the selected design. The agent uses those requests as background and the current frames as the visual reference.

The design conversation keeps a link to the run. Use the **From** link in the coding chat to return to the original conversation. For PR requests, **Changes** opens when the patch is ready. Review it before publishing the branch and opening a pull request.

For manual setup, click **Implement in project** beside **Export**. A [coding chat](docs/images/coding-start.png) opens next to the canvas. You can return to it from the branch row under the design, even after you close its tab.

1. Choose a trusted Git project with at least one commit. A linked Git project is already selected. Use **Add repository** to include [up to four repositories](docs/images/coding-multi-start.png), for example a website and an iOS app. Under **New worktree from**, keep the current branch or choose another local branch for each repository. This also sets the target for a draft pull or merge request. **Full access** is off by default for new Git coding chats. Enabling it lets the agent install dependencies, run commands, use connected tools and access files outside the worktree without asking. Enable it only for projects you trust. Follow-ups and preview runs keep the same access.
2. All frames are selected initially. Click a thumbnail to see a larger version. Use its checkmark to include or exclude that frame. **Only this frame** selects the displayed frame. **All frames** restores the whole set. The agent receives the checked frames in design order.
3. Edit the brief and use the model picker and send arrow at the bottom of the chat. Open the picker to check the active account or refresh the connection. Sorolla carries over your chat model and options when the coding agent supports them. It checks the signed-in account before launch. The starting title comes from the current conversation or design. The agent refines it during its first successful turn. You can rename it from the chat menu.
4. When you send the brief, Sorolla creates a new branch and a separate folder (a Git worktree) from the last commit on each selected branch. Your original folders keep their current branches and uncommitted edits. You can switch chats during a run. Follow-ups use the same worktrees and account. The transcript stays in the library after you quit. Live controls and screenshots last for the current app session.

While the coding agent works, send more instructions with **Queue** or your usual send shortcut. **Send next** moves a message to the front without stopping the current turn. If the queue is paused and the agent is idle, **Send now** runs just that message. Stopping the agent, an error or an account change pauses the remaining work. After a restart, review recovered text before sending it again.

#### Preview the implementation

The agent chooses the relevant platforms and can return both web and native app screenshots in one turn. [Preview](docs/images/coding-agent-gallery.png) opens automatically when images arrive. The gallery holds up to four images and labels their source. [Compare](docs/images/coding-compare.png) pairs a screenshot with a design frame. Click an image to enlarge it.

Choose **Run web**, **Run iOS**, **Run Android** or **Run both** to ask the agent to start the implementation and take screenshots. This sends a follow-up to the coding agent. Repeated actions share a row in chat. Expand it to check individual results and timing. A project may need dependencies, a working build or a simulator runtime before the agent can launch it.

To capture an existing build yourself, select **Web**, enter its localhost URL and choose a viewport. For **iOS**, open Simulator from the toolbar, run the app and refresh the device list. For **Android**, start an emulator in Android Studio. Select the running device and click **Capture**. Manual capture uses the running page or device without sending another prompt.

#### Review each repository

Use the [repository buttons](docs/images/coding-multi-preview.png) to switch patches. Finish all follow-ups before pushing the first branch. After a push the conversation becomes read-only, and you can still review and publish the other repositories independently.

**Changes** shows the staged patch. Use **Unified** or **Split** to compare lines and click a filename to collapse it. **Connect GitHub or GitLab** adds a missing origin shared by all worktrees. Confirm the repository and base branch before publishing.

Switch back to the design and return to the same review to pick up where you left off. While the window stays open, Sorolla remembers the selected repository, preview settings, collapsed files and scroll position. A new coding turn starts a fresh review.

Start from a branch already published on GitHub.com or GitLab.com. On GitHub, click **Open pull request** after reviewing the diff. Sorolla checks Git access and GitHub CLI sign-in, then asks the coding agent in the same chat to write the title and description. Sorolla verifies the staged patch again, pushes the reviewed branch, creates a pull request ready for review and opens its GitHub page. If the patch has changed, refresh the review with the agent before trying again.

For GitLab, choose [Prepare MR](docs/images/coding-gitlab.png). The [draft editor](docs/images/coding-pr.png) also opens if GitHub access needs attention or you have saved custom copy. Check the title, description and target branch. **Restore agent draft** replaces your edits with the latest suggestion. **Push & create draft** pushes the reviewed change and asks the authenticated host CLI (`gh` or `glab`) to create a draft. If that CLI is unavailable, choose **Push branch** and then **Finish on GitHub** or **Finish on GitLab**. After a successful push, retrying checks for an existing request before creating one. A confirmed request stays linked from its coding chat. The folder button and `git worktree list` help you find the worktree after closing the tab.

**Stop** cancels the remaining publication steps. If a push or pull request was already in progress, it may still finish. Check the branch and request on the host before retrying.

For folders outside Git, **Open in Terminal** starts that agent in the project with the request and paths to the rendered HTML. The files stay in a new `sorolla-design-*` subfolder for reference.

To include a build plan in a ZIP, choose **Export → ZIP with implementation prompt**. Optionally describe an implementation goal, select a signed-in account and click **Generate prompt**. This requests one Markdown draft from Codex, Claude or Gemini. It uses the active model for the same provider, otherwise its default model. It does not turn on Fast or switch to an API key.

Sorolla sends a bounded summary of this design’s text, reference filenames, links, asset descriptions, styles and rendered measurements, plus your goal. It excludes other designs, raw images, chats and repository files. Review any sensitive content before generating. Measurements sample the initial state of animations. Dense layouts may have truncated detail, flagged in the file map.

Review the prompt and correct any inferred behavior or assumptions. Copy it for another AI or developer, or use **Export ZIP**. The ZIP includes your edited `IMPLEMENTATION.md`, the measured `design.json` reference and standalone `index.html` plus `screen-2.html` and subsequent pages when present. Bundled assets are embedded in those pages. Extract the archive before opening it. Edits to the prompt live in the dialog until copied or exported. Regenerating offers **Restore previous**. Closing cancels unfinished work.

## Data and verification

The packaged app writes designs, chats, drafts and embedded assets to `~/Library/Application Support/Sorolla/studio.json`. Saves replace a temporary file atomically and retain the prior copy as `studio.json.bak`. Keep your own backups. To recover manually, quit Sorolla and preserve both copies before restoring the backup. The library is local JSON. Back up the sibling `Media/` directory along with the JSON files. Video and generated assets are stored there and referenced by ID. Saved API keys are encrypted separately using macOS-backed Electron safeStorage. Undo and redo retain up to 50 design states per folder during a session.

**While using your Mac**, run `npm run test:headless` for the Node and offline Chrome tests, or `npm test` for just the Node tests. The headless suite uses temporary profiles and leaves your desktop and clipboard alone. Native checks can activate Electron even when its windows are hidden. Reserve them for an available display. See [verification levels](CONTRIBUTING.md#verification-levels).

```sh
npm run check
npm run test:headless
npm audit
npm run package

# Requires an available display
npm run test:offline
npm run verify:background
npm run test:desktop
npm run verify-app
node scripts/screenshots.mjs
node scripts/precision.mjs
node scripts/interaction-shots.mjs
node scripts/studio-shots.mjs
node scripts/compare-check.mjs
node scripts/video-check.mjs assets/samples/sorolla-studio-loop.mp4 screenshots
node scripts/mix-check.mjs
node scripts/video-comments-check.mjs
```

The desktop tests use temporary profiles, local repositories and controlled provider fixtures. They exercise the Electron UI and exported files. The packaged check verifies the signature, all ten icon representations, deck editing, relaunch and keyboard presentation. The screenshot script opens the production app with a disposable profile, a sample theme, a synthetic PDF and English audio generated by macOS `say`. Its activity, model responses and draft previews use temporary test handlers installed outside the packaged code. That script requires an installed US English transcription model. It can check installed account status and Google quota. It never submits a model prompt to a provider. Playwright captures the web contents, so the native macOS window controls are outside the images.

The React editor is in `src/`. The Electron main process, provider adapters, style scanner and export renderer are in `desktop/`. The preload exposes a small set of typed actions. The build bundles the TypeScript sources and local assets with esbuild. Packaging uses Swift and iconutil to render the [gull over water icon](assets/ICON.md).

## References and credits

The [chat settings in T3 Code](https://github.com/pingdotgg/t3code/blob/146d4b690b0a8f9b92916c4ae0b991fcd708c31e/apps/web/src/components/settings/SettingsPanels.tsx#L1327) informed send-key choices and activity controls. [Orca’s chat behavior settings](https://github.com/stablyai/orca/blob/f0403374a4652fcd510c4ae5f1c89725b72f52a3/src/renderer/src/components/settings/chat/ChatBehaviorSetting.tsx) informed the focus on conversation behavior and provider-specific controls.

The implementation used [T3 Code's Codex launch arguments](https://github.com/pingdotgg/t3code/blob/146d4b690b0a8f9b92916c4ae0b991fcd708c31e/apps/server/src/provider/codexLaunchArgs.ts) as a reference for filtering overrides and restricting integrations. Stably's Orca informed [Claude output and permissions](https://github.com/stablyai/orca/blob/f0403374a4652fcd510c4ae5f1c89725b72f52a3/src/main/claude/structured/launch/claude-structured-launch-args.ts) and [read-only Codex probes](https://github.com/stablyai/orca/blob/f0403374a4652fcd510c4ae5f1c89725b72f52a3/src/main/codex-cli/codex-read-only-app-server-args.ts). Sorolla implements its own short-lived CLI turns. The [Claude Design announcement](https://www.anthropic.com/news/claude-design-anthropic-labs) and [getting started guide](https://support.claude.com/en/articles/14604416-get-started-with-claude-design) informed format and workflow coverage.

[T3 Code’s model picker](https://github.com/pingdotgg/t3code/blob/146d4b690b0a8f9b92916c4ae0b991fcd708c31e/apps/web/src/components/chat/ModelPickerContent.tsx) informed the cross-provider favorites list and the separate star action. [Orca’s favorites proposal](https://github.com/stablyai/orca/issues/66891) informed quick selection across providers. Sorolla stores named configurations including model options.

[Orca’s per-repository branch choices](https://github.com/stablyai/orca/blob/317dbf4d2a992fe17bd090b18ad15a98d81e4a67/src/renderer/src/components/new-workspace/branch-selection/ComposerMemberBaseBranchesSection.tsx) and [T3 Code’s worktree branch picker](https://github.com/pingdotgg/t3code/blob/5a9bad068991ebd9c19ec8e0151a983fcc92b06e/apps/web/src/components/WorktreeBaseBranchPicker.tsx) informed the starting branch controls in coding chats.

[Claude Academy’s design system guide](https://academy.claude.com/tutorials/create-a-design-system-with-claude) and [Anthropic’s handoff tutorial](https://claude.com/resources/tutorials/using-claude-design-for-prototypes-and-ux) informed the portable references. The exported tokens use a subset of the [Design Tokens Format](https://www.designtokens.org/tr/2025.10/format/) and [Color Module](https://www.designtokens.org/tr/2025.10/color/). System ZIPs follow the Claude design system layout.

The [public deck sources](https://github.com/pkarw/decks/tree/main/decks) provided examples for static component import checks. Local ZIPs used for those checks were assembled from the public markup. No original Claude Design archive was available.

Sample photography comes from Unsplash under the [Unsplash License](https://unsplash.com/license). Sources include [Florence by @rickpsd](https://unsplash.com/photos/florence-cityscape-with-duomo-cathedral-at-sunrise-zMFxCtkn9vI), [the lake](https://unsplash.com/photos/brown-house-near-body-of-water-zAjdgNXsMeg), [the ridge](https://images.unsplash.com/photo-1470071459604-3b5ec3a7fe05) and [the coast](https://images.unsplash.com/photo-1533105079780-92b9be482077). Interface icons use Lucide. Provider marks use LobeHub's SVG icon package.
