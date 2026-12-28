"""Independent small-input checks for the public samples and synthetic grading cases."""
from collections import deque
from itertools import combinations
import json
from pathlib import Path

content = Path(__file__).resolve().parents[1] / "content"


def reference(problem, data):
    fields = data.split()
    if problem == "unique":
        return next((i for i, c in enumerate(fields[0]) if data.count(c) == 1), -1)
    if problem == "brackets":
        s = fields[0]
        while s:
            smaller = s.replace("()", "").replace("[]", "").replace("{}", "")
            if smaller == s:
                return "NO"
            s = smaller
        return "YES"
    if problem == "window":
        s = fields[0]
        return max(j-i for i, j in combinations(range(len(s)+1), 2) if len(set(s[i:j])) == j-i)
    if problem in ("route", "reach"):
        rows, cols = map(int, fields[:2])
        grid = fields[2:]
        assert len(grid) == rows and all(len(row) == cols for row in grid)
        seen = {(0, 0, 0)}
        queue = deque([(0, 0, 0, 0)])
        while queue:
            r, c, walls, length = queue.popleft()
            if problem == "route" and (r, c) == (rows-1, cols-1):
                return length
            for x, y in ((r-1, c), (r+1, c), (r, c-1), (r, c+1)):
                if not (0 <= x < rows and 0 <= y < cols):
                    continue
                state = (x, y, walls + (grid[x][y] == "#"))
                if state not in seen and state[2] <= int(problem == "route"):
                    seen.add(state)
                    queue.append((*state, length+1))
        return len(seen) if problem == "reach" else -1

    n, *values = map(int, fields)
    if problem in ("bookings", "rooms"):
        slots = list(zip(values[::2], values[1::2]))
        assert len(slots) == n
        peak = max(sum(a <= start < b for a, b in slots) for start, _ in slots)
        return peak if problem == "rooms" else ("YES" if peak > 1 else "NO")
    if problem == "warmer":
        assert len(values) == n
        return " ".join(str(next((j-i for j in range(i+1, n) if values[j] > temp), 0))
                        for i, temp in enumerate(values))
    target, *numbers = values
    assert len(numbers) == n
    if problem == "pairs":
        answer, = [(i, j) for i, j in combinations(range(n), 2) if numbers[i]+numbers[j] == target]
        return "%d %d" % answer
    assert problem == "ranges"
    return sum(sum(numbers[i:j]) == target for i, j in combinations(range(n+1), 2))


if __name__ == "__main__":
    pool = json.loads((content / "problems.json").read_text())
    tests = json.loads((content / "development-cases.json").read_text())
    assert sorted(p["minutes"] for p in pool) == [30]*5 + [45]*5
    assert len(tests) == len(pool) and set(tests) == {p["id"] for p in pool}
    total = 0
    for p in pool:
        assert p["samples"] and tests[p["id"]] and p["followup"] and len(p["hints"]) >= 2
        for case in p["samples"] + tests[p["id"]]:
            expected = reference(p["id"].split("-")[0], case["input"])
            assert str(expected) == case["expected"], (p["id"], case, expected)
            total += 1
    print(f"Verified {total} cases across {len(pool)} problems.")
