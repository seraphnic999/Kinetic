# -*- coding: utf-8 -*-
"""Compose the illustration prompts from prompts.json.

The prompt for an exercise is never written by hand: it is the shared style
preamble with this exercise's poses, gear, view and muscle tiers slotted in.
That is what keeps eighty-five pictures looking like one set rather than
eighty-five separate commissions.

  python -I build.py                      # list every exercise and its tiers
  python -I build.py "Bench Press"        # print one composed prompt
  python -I build.py --requests out.json  # the whole batch, ready to submit
  python -I build.py --requests out.json --only "Squat,Plank"

The emitted requests carry the model block from prompts.json and the style
reference image, and are consumed by whatever submits them to Higgsfield.
"""
import io, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
P = os.path.join(HERE, "prompts.json")


def load():
    return json.load(io.open(P, encoding="utf-8"))


def compose(art, name):
    """The full prompt text for one exercise."""
    e = art["exercises"][name]
    h = art["highlight"]

    parts = [h["primary"].replace("{PRIMARY}", e["primary"])]
    sec = e.get("secondary") or []
    if sec:
        # "A and B", not "A, B" -- the model reads a list as a set of separate
        # instructions and has been known to colour only the last one.
        joined = sec[0] if len(sec) == 1 else " and the ".join(sec)
        parts.append(h["secondary"].replace("{SECONDARY}", joined))
    parts.append(h["rest"])

    return (art["style"]
            .replace("{NAME}", name.upper())
            .replace("{START}", e["start"])
            .replace("{END}", e["end"])
            .replace("{GEAR}", e["gear"])
            .replace("{HIGHLIGHT}", " ".join(parts))
            .replace("{VIEW}", art["views"][e["view"]]))


def requests(art, names):
    out = []
    for i, name in enumerate(names):
        params = dict(art["model"])
        params["prompt"] = compose(art, name)
        params["medias"] = [{"role": "image_references",
                             "value": art["reference_job"]}]
        params["use_unlim"] = False
        out.append({"index": i, "name": name,
                    "slug": art["exercises"][name]["slug"], "params": params})
    return out


def main():
    art = load()
    names = list(art["exercises"])
    argv = sys.argv[1:]

    if "--requests" in argv:
        dst = argv[argv.index("--requests") + 1]
        if "--only" in argv:
            want = [s.strip() for s in argv[argv.index("--only") + 1].split(",")]
            unknown = [w for w in want if w not in art["exercises"]]
            if unknown:
                sys.exit("unknown exercise(s): %s" % unknown)
            names = want
        reqs = requests(art, names)
        io.open(dst, "w", encoding="utf-8").write(
            json.dumps(reqs, indent=1, ensure_ascii=False))
        print("%d request(s) -> %s" % (len(reqs), dst))
        return

    if argv:
        name = argv[0]
        if name not in art["exercises"]:
            sys.exit("unknown exercise: %s" % name)
        print(compose(art, name))
        return

    for n in names:
        e = art["exercises"][n]
        sec = e.get("secondary") or []
        print("%-28s %-10s %s%s" % (
            n, e["view"], e["primary"].split(" muscle")[0],
            ("  + " + ", ".join(s.split(" muscle")[0] for s in sec)) if sec else ""))
    print("\n%d exercises" % len(names))


main()
