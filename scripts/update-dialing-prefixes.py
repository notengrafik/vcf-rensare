#!/usr/bin/env python3
"""Regenerate the inline dialing-prefix table from libphonenumber metadata.

Usage: python3 scripts/update-dialing-prefixes.py /path/to/PhoneNumberMetadata.xml
This is an optional maintainer tool; the app itself has no runtime dependencies.
"""
import collections
import json
import pathlib
import re
import sys
import textwrap
import xml.etree.ElementTree as ET


def national_prefixes(territory):
    prefix = territory.get("nationalPrefix", "")
    if prefix and not re.fullmatch(r"[0-9]{1,2}", prefix):
        raise ValueError(f"Unexpected national prefix for {territory.get('id')}: {prefix}")
    prefixes = {prefix}
    parsing = territory.get("nationalPrefixForParsing", "")
    # Recognize simple alternative trunk prefixes (e.g. Lithuania [08]).
    # Deliberately do not infer carrier selections or missing area codes from
    # complex regexes or nationalPrefixTransformRule.
    if prefix and parsing and re.fullmatch(r"[0-9\[\]|?]+", parsing):
        candidates = [str(n) for n in range(10)] + [f"{n:02d}" for n in range(100)]
        prefixes.update(p for p in candidates if re.fullmatch(parsing, p))
    if territory.get("countryCode") == "1":
        prefixes.add("")  # NANP permits a complete national number without trunk 1.
    return prefixes


def generate(xml_path):
    countries = collections.defaultdict(list)
    for territory in ET.parse(xml_path).findall(".//territory"):
        if territory.get("id") != "001":  # No national plan for non-geographical codes.
            countries[territory.get("countryCode")].append(national_prefixes(territory))
    groups = collections.defaultdict(list)
    for code, region_prefixes in countries.items():
        # Shared calling codes are used only with rules common to their regions.
        common = set.intersection(*region_prefixes)
        if common:
            groups[tuple(sorted(common))].append(code)
    lines = ["const NATIONAL_DIALING_PREFIXES = new Map(["]
    for prefixes, codes in sorted(groups.items()):
        wrapped = textwrap.wrap(" ".join(sorted(codes, key=int)), width=90)
        chunks = [json.dumps(line + (" " if i < len(wrapped) - 1 else ""))
                  for i, line in enumerate(wrapped)]
        lines.append("  [" + json.dumps(prefixes) + ", " + " +\n    ".join(chunks) + "],")
    lines.append("].flatMap(([prefixes, codes]) => codes.split(' ').map(code => [code, prefixes])));")
    return "\n".join(lines)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    print(generate(sys.argv[1]))
