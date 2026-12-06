import argparse
import html
import json
import re
import zipfile


def read_names(filepath):
    """Read the first column of the first sheet of an .ods file."""
    with zipfile.ZipFile(filepath) as ods:
        content = ods.read('content.xml').decode('utf-8')

    names = []
    for row in re.findall(r'<table:table-row[^>]*>(.*?)</table:table-row>', content, re.S):
        cells = re.findall(r'<text:p[^>]*>(.*?)</text:p>', row, re.S)
        if not cells:
            continue
        name = html.unescape(re.sub(r'<[^>]+>', '', cells[0]))
        name = ' '.join(name.split())
        if name:
            names.append(name)
    return names


def unique_names(names):
    """Give repeated names a suffix so every guest can be seated separately."""
    seen = {}
    result = []
    for name in names:
        key = name.lower()
        seen[key] = seen.get(key, 0) + 1
        result.append(name if seen[key] == 1 else f"{name} ({seen[key]})")
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Export the guest list for the seating page.")
    parser.add_argument('-f', '--file', default='GuestList.ods', help='Path to the guest list spreadsheet')
    parser.add_argument('-o', '--out', default='src/pages/Seating/guests.json', help='Where to write the JSON')
    args = parser.parse_args()

    guests = unique_names(read_names(args.file))
    with open(args.out, 'w', encoding='utf-8') as file:
        json.dump(guests, file, ensure_ascii=False, indent=2)
        file.write('\n')

    print(f"Wrote {len(guests)} guests to {args.out}")
    duplicates = [g for g in guests if g.endswith(')')]
    if duplicates:
        print("Renamed duplicates:", ", ".join(duplicates))
