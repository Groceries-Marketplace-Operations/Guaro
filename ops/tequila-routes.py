"""Render both public prefixes from the same live upstream configuration."""
import re
import sys
from pathlib import Path


def render(text):
    legacy = re.compile(
        r"^(?P<i>[ \t]*)handle /guaro/(?P<route>api/\*|uploads/\*|\*) \{\n"
        r"(?P<body>.*?)^(?P=i)\}[ \t]*$", re.MULTILINE | re.DOTALL
    )
    matches = list(legacy.finditer(text))
    if not matches:
        raise ValueError("Missing legacy Tequila routes")
    for match in matches:
        if not re.search(r"^\s*reverse_proxy guaro-(?:backend|frontend)-1:", match["body"], re.M):
            raise ValueError("Unrecognized legacy upstream")
        if not re.search(r"^\s*uri strip_prefix /guaro(?:/api)?\s*$", match["body"], re.M):
            raise ValueError("Unrecognized legacy prefix")
    routes = [match["route"] for match in matches]
    if routes != ["api/*", "uploads/*", "*"] * routes.count("*"):
        raise ValueError("Incomplete legacy site configuration")
    aliases = [match[0].replace("/guaro", "/tequila") for match in matches]
    existing = re.findall(r"^\s*handle /tequila/", text, re.M)
    if existing:
        if len(existing) != len(matches) or any(text.count(alias) != aliases.count(alias) for alias in aliases):
            raise ValueError("Existing Tequila routes differ from their legacy equivalents")
    else:
        text = legacy.sub(lambda match: match[0].replace("/guaro", "/tequila") + "\n" + match[0], text)
    redirect = re.compile(r"^(?P<i>[ \t]*)redir /guaro /guaro/ permanent$", re.M)
    if len(redirect.findall(text)) != routes.count("*"):
        raise ValueError("Missing legacy root redirect")
    if "redir /tequila /tequila/ permanent" not in text:
        text = redirect.sub(lambda m: m["i"] + "redir /tequila /tequila/ permanent\n" + m[0], text)
    text = text.replace("redir / /guaro/ permanent", "redir / /tequila/ permanent")
    return text.replace("(/guaro/api/didi-order-webhooks/)", "(/(guaro|tequila)/api/didi-order-webhooks/)")


if __name__ == "__main__":
    sys.stdout.write(render(Path(sys.argv[1]).read_text(encoding="utf-8")))
