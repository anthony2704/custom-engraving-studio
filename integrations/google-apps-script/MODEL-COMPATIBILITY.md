# Product model compatibility

The Cloudflare intake validates `product`, optional `productId`, and optional
`productCode` against the identities in `products.js`. Unknown names and
mismatched IDs or codes are rejected before Google is called. The local intake
checks exercise every catalog entry to keep these allowlists aligned.

Existing deployed Apps Script versions accept only `product: "Classic"`.
Cloudflare preserves that wire field and sends the canonical selection in
`actualProduct`, `productId`, and `productCode`. It also prefixes both `note`
(read by v1) and `customerNote` (read by v2) with:

```text
[Sản phẩm: Zorro Z91328C | Mã: Z91328C]
```

This makes the selected model visible in the email and saved request even
before the owner redeploys Apps Script. Legacy subjects and the top-level
`product` field continue to say Classic; the generated note prefix identifies
the actual selection. Normal submissions use one POST, with no capability probe
or additional Google permission. An older model-aware deployment can reject a
new catalog entry it does not recognize. Only an explicit successful-HTTP JSON
response with `success: false` and `code: "INVALID_FIELD"` permits one
compatibility retry. The storage and email flags must be absent or exactly
`false`; an included request ID must match. Validation happens before Drive or
mail operations, so the retry keeps the same request ID and uses Classic in all
product identity fields. Every note field, including `originalCustomerNote`,
retains the generated model name/code prefix. There are at most two POSTs.
Unknown responses, HTTP errors, malformed flags, storage/conflict/authentication
errors and timeouts never trigger this automatic retry.

The compatibility notes remain capped at 3000 characters. With a long customer
note, legacy backends receive the model prefix, as much customer text as fits,
and the phone suffix. `originalCustomerNote` preserves the complete customer
text for v3. No change is made to Classic notes, preserving pending request
fingerprints during deployment.

Apps Script source v3 reads the canonical model, stores `product`, `productId`,
and `productCode` in `request.json`, and uses that model in the email subject,
body, and attachment filenames. Updating an existing Google deployment is
optional for accepting catalog orders; it enables those structured fields and
dynamic email titles. Use the owner's existing Apps Script project, replace
`Code.gs`, then **Deploy > Manage deployments > Edit > New version > Deploy**.
Keep the existing `/exec` URL and Script Properties.

Version 3 accepts replay fingerprints from existing v1/v2 records so retrying a
previously saved request does not create another folder or send a duplicate
email. Historical request records are preserved. A model-specific replay must
match its generated legacy model prefix; an old Classic order cannot be
relabeled by supplying a different model.

If a compatibility request was saved as Classic by a v3 deployment, an exact
generated model prefix and its saved wire fingerprint allow the same request
to be recognized after that Google deployment is upgraded. A retry reuses the
existing folder and mail status. Historical records are preserved, so their
structured product field can remain Classic while the note identifies the
selected model; an unprefixed Classic order cannot be relabeled this way.

Local verification (all network and mail operations are mocked):

```text
node scripts/check-intake.mjs
node scripts/check-google-apps-script.mjs
```
