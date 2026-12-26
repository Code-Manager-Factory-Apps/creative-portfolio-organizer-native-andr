# Native showcase sharing

The export frontend hands a `File` containing only `text/html` to the platform Web Share API. Android and iOS WebViews present their system share sheet when the host exposes file sharing. Desktop builds use the app Documents save target when no file share target is available. The Rust `showcase_share` command stages a private cache copy for platform bridges that need a file URL; `showcase_cancel` removes staged files when a share is dismissed or fails.

The staged file is bounded to 100 MiB, named by the caller after validation, written atomically, and replaced on the next share. No network service is involved.
