"""List Python call sites worth reviewing before changing approval SDKs."""

import argparse
import ast
from pathlib import Path

SAMPLE = """from humanlayer import HumanLayer
hl = HumanLayer()

@hl.require_approval()
def send_email(to, subject, body):
    ...

ask = hl.human_as_tool()
"""


def method(node):
    if isinstance(node, ast.Attribute):
        return node.attr
    if isinstance(node, ast.Name):
        return node.id
    return None


def findings(source):
    tree = ast.parse(source)
    rows = []
    decorators = set()
    for node in ast.walk(tree):
        if not isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            continue
        for wrapper in node.decorator_list:
            target = wrapper.func if isinstance(wrapper, ast.Call) else wrapper
            if method(target) != "require_approval":
                continue
            decorators.add(wrapper)
            kind = "async def" if isinstance(node, ast.AsyncFunctionDef) else "def"
            hint = (
                "check options manually"
                if isinstance(wrapper, ast.Call) and (wrapper.args or wrapper.keywords)
                else "choose an action and a reviewer summary"
            )
            rows.append((wrapper.lineno, f"{kind} {node.name} | {hint}"))
    for call in ast.walk(tree):
        if not isinstance(call, ast.Call) or call in decorators:
            continue
        name = method(call.func)
        if name == "human_as_tool":
            rows.append((call.lineno, "human_as_tool | keep a separate question channel"))
        elif name == "require_approval":
            rows.append((call.lineno, "require_approval call | inspect how the result is used"))
    return sorted(rows)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("file", nargs="?", type=Path, help="one UTF-8 Python file, default: sample")
    args = parser.parse_args()
    try:
        source = SAMPLE if args.file is None else args.file.read_text(encoding="utf-8-sig")
        matches = findings(source)
    except (OSError, UnicodeError, SyntaxError, ValueError, RecursionError):
        parser.error("Cannot parse this file. Check access, encoding and Python version.")
    print("Sample" if args.file is None else "Your file", "| name matches only")
    for line, message in matches:
        print(f"Line {line}: {message}")
    print(f"{len(matches)} candidates. Check aliases and indirect calls by hand.")


if __name__ == "__main__":
    main()
