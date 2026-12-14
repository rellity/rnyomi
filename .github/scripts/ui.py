#!/usr/bin/env python3
"""Prints the centre "x y" of the first node in a uiautomator dump whose text or
content-desc equals the argument. Exits 1 when there is none."""
import re
import sys
import xml.etree.ElementTree as ET

want = sys.argv[2]
for node in ET.parse(sys.argv[1]).iter("node"):
    if want in (node.get("text"), node.get("content-desc")):
        x1, y1, x2, y2 = map(int, re.findall(r"\d+", node.get("bounds", "")))
        print((x1 + x2) // 2, (y1 + y2) // 2)
        sys.exit(0)
sys.exit(1)
