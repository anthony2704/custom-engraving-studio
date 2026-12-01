# Khắc riêng

Buildless static product designers for Classic and the 22 Zorro models, with separate front/back faces and product-specific photos.

## Zorro collection

`/san-pham/` lists the 22 names/codes supplied by the shop. Each card presents the front and back side by side, with accent-insensitive name/code search and a larger two-face preview when photos exist. Its **Khắc riêng** link opens that model's own designer at `/san-pham/<id>/`. `/san-pham/classic/` serves the Classic designer; `/` remains its alias. Editor brand/breadcrumb links return to the collection.

Import product photos directly into the prepared `public/products/<id>/` folders: put `front.png` and `back.png` in the model's own folder. JPG, JPEG and WEBP extensions also work. For example, Z91328C uses `public/products/z91328c/front.png` and `public/products/z91328c/back.png`. On GitHub, open that folder and choose **Add file > Upload files**, upload both photos and commit; the existing GitHub Actions workflow publishes them. The complete folder list and Vietnamese instructions are in `public/products/README.txt`.

The static sync copies the contents of `public/` to the site root and discovers local photos where the corresponding `products.js` image field is empty. The example above is served as `/products/z91328c/front.png`. If you prefer external images, set each model's exact `images.front` and `images.back` HTTPS URLs in `products.js`; explicit URLs take precedence over imported files. Empty or failed images show photo placeholders, never Classic renders or another model's photos. Descriptive product names have no invented SKU codes. Keep IDs stable because they define editor routes and saved drafts. Each model's optional `editor` config supports `imageFit:'contain'` and `bounds:{x,y,width,height}` in the editor's 900×1350 canvas coordinates; use `bounds:{front:{...},back:{...}}` for different engraving rectangles on the two faces. Omit bounds until the actual photos are fitted.

Each Zorro editor saves an independent browser draft under `product:<id>`; Classic retains its historical `current` draft. The photo renderer trims white/transparent margins for display, keeps the original photo proportions, and shares the same render with preview, downloads and submissions. Both photos must load successfully before these actions are available. Use local uploaded files for reliable exports; external image hosts must permit cross-origin Canvas access. Draft text/artwork can be prepared while product photos are pending. The Classic material selector is hidden for fixed-photo Zorro models.

Photographed products can define `editor.engravingArea:{front:{x,y,width,height,radius},back:{...}}`. Coordinates and dimensions are fractions of the original, uncropped photo; radius is a fraction of its smaller dimension. This keeps calibrated guides aligned with the product after margin trimming and scaling. Z91328C is calibrated separately on both photos, with an even inset inside the silver panel and rounded corners. An explicit legacy `editor.bounds` still takes precedence. Guides appear only while editing and are omitted from PNG previews, downloads and submitted images.

The shop's three plain models explicitly reuse the existing Classic material previews: `vang-tron` uses gold, `bac-tron` uses silver, and `dong-do-copper` uses copper. Their `front.png` and `back.png` are clean 900×1350 renders from the Classic Canvas renderer, without customer artwork or editing guides. Their normalized engraving regions match Classic's original safe area. These files can later be replaced through the same photo-import folders.

Run `node scripts/sync-static.mjs` to prepare `dist/`, including the collection, Classic designer, all 22 Zorro editor pages with model-specific titles/descriptions, shared assets and the Apps Script download. GitHub Actions runs it before every deployment. The source editor uses root-absolute asset URLs so nested routes work. Run `node scripts/check-product-catalog.mjs` for collection behavior and route checks.

## Receiving customer designs

The preferred receiver is Google Apps Script through the same-origin Pages Function at `/api/design-requests`. Setup instructions are in `ket-noi-google.html`; Apps Script source is in `integrations/google-apps-script/Code.gs`. The downloadable copy at `dist/google-apps-script-code.txt` must match that source.

One-time Google setup: paste `Code.gs` into a new project, run `setup()`, and deploy a Web app executing as the owner with anonymous **Anyone** access. Store the `/exec` URL as `GOOGLE_APPS_SCRIPT_URL` and the generated `DESIGN_INTAKE_SECRET` Script Property as an encrypted Cloudflare Pages secret of the same name. Redeploy Pages after saving both values. No credentials belong in browser code or source control.

Google saves separate front/back PNGs and `request.json` in the owner's private Drive under `normalized-customer-email/requestId/`, then sends both attachments and previews to `khoa.v.nguyen.work@gmail.com`. Email and optional phone are recorded and included in the email. A stored request is accepted even if email fails; the installed five-minute retry trigger retries pending emails in both the historical flat layout and the new nested layout. Consumer Gmail's Apps Script sending quota is currently 100 recipients per day. There is no guaranteed email arrival time. `setup()` authorizes services but sends no email.

To update an existing Google integration, replace `Code.gs` in the same project and use **Deploy > Manage deployments > Edit > New version > Deploy**. This retains the deployment URL, Script Properties, and Cloudflare secrets. Do not create a replacement project. Historical root request folders stay in place; retries for an existing root request reuse that folder.

The browser uses Google only when the Function reports valid configuration. Until then it retains FormSubmit as the migration fallback. A failed Google request is never retried through FormSubmit. The request ID survives retries/timeouts in the browser tab; Apps Script rejects different content under an existing ID. Success requires explicit `success: true`, `stored: true`, and the matching ID; HTTP 200 or an iframe load cannot count as success. Mail delivery is reported separately as `emailSent`. Email retry is at least once: a rare failure after sending but before saving the send result can produce a duplicate email carrying the same request ID.

The Pages Function receives a JSON `POST` with:

- `requestId`, `name`, `email`, optional `phone`, `contact` (legacy email alias), `note`, and `product`
- `designs.front` and `designs.back`, each a PNG data URL

The Function adds the shared secret server side and follows Google's ContentService redirect to read JSON. It returns no private Drive URLs. During a v1-to-v2 Apps Script rollout, `customerNote` retains the full original note while `note` is capped at 3000 characters including a phone suffix so the old script still captures the phone. The v2 script stores email/phone separately and uses the original `customerNote`. JSON is limited to 14 MiB; each PNG to 5 MiB. FormSubmit fallback still uses native multipart with one combined PNG and a full-page redirect. The form offers ZIP downloads if the receiver cannot confirm receipt.

Local contract checks (mocked network, Drive and mail; no messages sent): `node scripts/check-intake.mjs` and `node scripts/check-google-apps-script.mjs`. Real Google authorization, deployment and a real design submission are required to measure email latency and confirm delivery.

The editor supports text, preset vector artwork, basic geometric shapes, uploaded PNG/JPG/WEBP/SVG files, front/back views, drag positioning, size and color adjustments, undo/redo, and an IndexedDB draft on the current browser.

Product finish choices — Vàng xước, Bạc xước, Đồng đỏ — stay above the preview from the initial empty design and across all tool tabs. Choosing a finish preserves both faces' artwork and supports undo/redo. Historical black finish drafts normalize to copper without removing artwork. Check with `node scripts/check-finish-picker.mjs`.

Each face supports multiple independent text components. Use **Chữ > Thêm chữ**, or **Thiết kế > + > Chữ**, to begin a new text draft. Typing creates its own layer; the text dropdown selects an existing layer for editing or deletion. Font, style, color, size, position and text are stored per layer and included in the existing two-face exports.

Check text layer interactions with `node scripts/check-text-components.mjs` (local DOM simulation, no browser or network).

Selected images can be resized directly by dragging any corner handle, keeping their aspect ratio and the opposite corner fixed. Handle hit areas use screen pixels for mouse/touch and respect preview zoom. The size slider scales both dimensions, and a completed move/resize gesture is one undo step. Image selection bounds follow the fitted image rather than its old container. Run `node scripts/check-image-resize.mjs` for local geometry and pointer interaction checks.

Selected text and images also have a circular rotation handle connected to the selection frame. Drag it through 360°, hold Shift to snap to 15° increments, or use **Góc xoay**, **+90°**, and **Đặt lại** in the selected object's controls. The handle remains reachable near canvas edges and supports mouse/touch at any preview zoom. Rotated image corners preserve aspect ratio and their opposite anchor. Each rotation gesture or committed angle is one undo step; rotation is stored per layer and face in existing drafts and included in both PNG exports. Old drafts without an angle render at 0°. Rotation handles and editing guides are excluded from exported images. Check with `node scripts/check-rotation.mjs`.

Press **Delete** to remove the selected component on the current face, with the existing undo and autosave behavior. Clicking the canvas gives it keyboard focus. Text/number inputs, textareas, selects, editable content, open dialogs, IME composition and modified shortcuts keep their normal editing behavior. Holding Delete removes only one component per key press. Check with `node scripts/check-keyboard-delete.mjs`.

Brushed silver and copper have dedicated Canvas materials: silver has a bright warm-neutral face, fine grain and chrome edges; copper has a polished orange-red face and matching copper rim/hinge. Front/back previews and exports use the same deterministic renderers. Check material isolation and guide-free exports with `node scripts/check-silver-finish.mjs`.

Customers can download both faces together as a ZIP containing separate front and back PNG files.
