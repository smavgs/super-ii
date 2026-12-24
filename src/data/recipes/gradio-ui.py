import json
import os
import sys

# CVE-2026-137940. None prevents normal imports of the optional image math modules.
for _module in ("PIL.ImageMath", "PIL._imagingmath"):
    if sys.modules.get(_module) is not None:
        raise RuntimeError("Pillow image math loaded before startup")
    sys.modules[_module] = None

import gradio as gr
from superii.recipes import Recipe
from superii.recipes.project import Project


def make_ui(project):
    return gr.Interface(
        fn=lambda text: json.dumps(project.predict(text), ensure_ascii=False, indent=2),
        inputs=gr.Textbox(label="Question or prompt"),
        outputs=gr.Textbox(label="Result and sources"),
        title="Super ii project",
        analytics_enabled=False,
    )


if __name__ == "__main__":
    token = os.environ.get("SUPERII_APP_TOKEN", "")
    if len(token) < 32:
        raise ValueError("Set SUPERII_APP_TOKEN to a random value of 32+ characters")
    project = Project(Recipe.read())
    try:
        project.load()
        make_ui(project).queue(default_concurrency_limit=1, max_size=8).launch(
            server_name="127.0.0.1",
            share=False,
            auth=("superii", token),
            show_error=False,
            blocked_paths=[
                os.path.abspath("documents"),
                os.path.abspath("index"),
                os.path.abspath(".env"),
                os.path.expanduser("~/.cache/superii"),
            ],
        )
    finally:
        project.close()
