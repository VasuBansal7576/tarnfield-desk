# Evidence reader

This directory contains the original, unmodified, quantized ONNX checkpoint and vocabulary from [cross-encoder/ms-marco-MiniLM-L6-v2](https://huggingface.co/cross-encoder/ms-marco-MiniLM-L6-v2/tree/233902d25c440f23af6f7d6e94d2946bac0bee0a), released under Apache 2.0. See [the upstream model card](https://huggingface.co/cross-encoder/ms-marco-MiniLM-L6-v2/blob/233902d25c440f23af6f7d6e94d2946bac0bee0a/README.md) for training, authorship and intended use. The local filenames and compression for transport are packaging changes.

| Local file | Upstream file | SHA-256 |
|---|---|---|
| reader.onnx | onnx/model_quint8_avx2.onnx | c80a8b34256ea453093d612e3ac48d3d965a0c0a48c7906709af8b8e28461bf9 |
| vocab.txt | vocab.txt | 07eced375cec144d27c900241f3e339478dec958f92fddbc551f295c992038a3 |

The inference engine is [Microsoft ONNX Runtime Web v1.31.1](https://github.com/microsoft/onnxruntime/tree/v1.31.1). The build takes its single-threaded WebAssembly runtime from the locked NPM package. The original engine license and third-party notices accompany the model license here and in both distributions.

MiniLM scores English question/passage pairs. Its logits measure relative retrieval relevance. They cannot establish truth, resolve conflicting accounts, or measure risk. The browser ranks transcribed material, including recognized PDF fields, workbook rows and human-confirmed scan text. No fine-tuning used the demo, the answer keys or any customer data.
