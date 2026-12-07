# Third-party notices

## Voices

Naveen Studio's voices (KAIRO, ATLAS and LYRA) use **Kokoro-82M** by hexgrad, licensed under the Apache License 2.0
(https://huggingface.co/hexgrad/Kokoro-82M). The model files are not part of this repository: Naveen Studio downloads
the ONNX version (`onnx-community/Kokoro-82M-v1.0-ONNX`, revision `1939ad2`) from Hugging Face only when you press
Download in Settings → Voices.

The voices run through **kokoro-js** 1.2.1 (Apache License 2.0, https://github.com/hexgrad/kokoro), installed from npm.

## Font

The interface uses **Google Sans Flex** (Copyright 2015 Google LLC), licensed under the SIL Open Font License 1.1
(`app/fonts/OFL.txt`), installed from npm as `@fontsource-variable/google-sans-flex`. `app/fonts/google-sans-flex-latin-studio.woff2`
is a modified copy of its Latin file: the width and grade axes are fixed at their defaults to make it smaller (see `app/fonts.css`).
