# ComfyUI registry evidence renewal

The communications release's normal validation found that the ComfyUI registry review expired on 5 December 2026. The integration was rechecked on 6 December; its commands, pinned CLI version and `registry-supported` status are unchanged.

Sources reviewed:

- [Official model directories and loader guidance](https://docs.comfy.org/basic-concepts/models): checkpoint files belong under `models/checkpoints`; the workflow and loader must match the model. Safetensors alone does not establish compatibility.
- [Official CLI guidance](https://docs.comfy.org/comfy-cli/getting-started): installation and local model management remain supported. Newer CLI cloud features are not silently substituted for the existing pinned local contract.
- [Pinned comfy-cli 1.5.3 distribution](https://pypi.org/project/comfy-cli/1.5.3/): the existing pin was installed into a disposable Python 3.12 environment for help-only probes.

The package's Typer application was invoked with `CliRunner`; its config-directory map was redirected to a dedicated temporary directory before importing the command application. The user's HOME, installed ComfyUI and normal CLI configuration were not changed.

| Probe | Result |
| --- | --- |
| Root `--help` | Exit 0; workspace, skip-prompt and telemetry choices present |
| `--skip-prompt --no-enable-telemetry install --help` | Exit 0; version, skip-manager and CPU flags present |
| `--skip-prompt --no-enable-telemetry model download --help` | Exit 0; URL, relative path and filename flags present |
| `--skip-prompt --no-enable-telemetry launch --help` | Exit 0; extra arguments after `--` supported |

The pinned source forwards launch extras; the registry retains the loopback `127.0.0.1:8188` arguments. No ComfyUI installation, model download, custom node, image inference, accelerator test or service launch was performed. This renews the bounded command/documentation review, not an execution-quality claim. The next review expires 6 March 2027, within the existing 90-day cadence.
