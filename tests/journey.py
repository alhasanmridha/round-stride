"""Run against a local, disposable Roundstride installation only."""
from concurrent.futures import ThreadPoolExecutor
from http.client import HTTPConnection
from json import dumps, loads
from time import sleep
from uuid import uuid4
import os

PORT = int(os.environ.get("PORT", 8080))
owner = "demo-" + str(uuid4())


def api(path, data=None, method=None, status=200, token=owner):
    con = HTTPConnection("127.0.0.1", PORT, timeout=10)
    con.request(method or ("GET" if data is None else "POST"), "/api/v1/" + path,
                dumps(data) if data is not None else None,
                {"Authorization": "Bearer " + token, "Content-Type": "application/json"})
    response = con.getresponse()
    content = response.read()
    con.close()
    assert response.status == status, (path, response.status, content[:200])
    return loads(content)


def until(path, key, pending):
    for _ in range(240):
        row = api(path)
        if row[key] != pending:
            return row
        sleep(0.25)
    raise AssertionError("Timed out on " + path)


if __name__ == "__main__":
    assert api("config") == {"local": True, "supabase": None, "voice": False}
    settings = dict(minutes=30, language="python")
    api("me", token="", status=401)
    api("interviews", dict(minutes=10, language="python"), status=422)
    with ThreadPoolExecutor(2) as pool:
        a, b = list(pool.map(lambda _: api("interviews", settings), range(2)))
    assert a == b and "problem" not in a
    path = "interviews/" + a["id"]
    api(path + "/start", dict(settings, controller=str(uuid4())), status=409)
    assert api("me")["eligible"]
    controller = api(path + "/voice", {})["controller"]

    def start():
        return api(path + "/start", dict(settings, controller=controller))

    with ThreadPoolExecutor(2) as pool:
        s, repeat = list(pool.map(lambda _: start(), range(2)))
    assert s["deadline"] == repeat["deadline"] and s["problem"] == repeat["problem"]
    assert not api("me")["eligible"]
    assert "hints" not in s["problem"] and "checks" not in s
    other = "demo-" + str(uuid4())
    api(path, status=404, token=other)

    def edit(revision, source):
        return dict(controller=controller, revision=revision, source=source)

    first = edit(0, "print(input())")
    assert api(path + "/draft", first, "PUT")["revision"] == 1
    controller = api(path + "/voice", {})["controller"]
    assert not api(path + "/presence", {"controller": first["controller"]})["active"]
    assert api(path + "/presence", {"controller": controller})["active"]
    assert start()["deadline"] == s["deadline"] and start()["source"] == first["source"]
    api(path + "/draft", first, "PUT", status=409)
    api(path + "/draft", edit(0, "stale"), "PUT", status=409)
    api(path + "/runs", dict(controller=controller, revision=1, request_id=str(uuid4()), sample_id=98), status=422)

    def submit(rev, **kwargs):
        run = dict(controller=controller, revision=rev, request_id=str(uuid4()), **kwargs)
        return path + "/runs/" + api(path + "/runs", run)["id"]

    custom = submit(1, input="Hello\n")
    api(path + "/draft", edit(1, "print('wrong')"), "PUT")
    result = until(custom, "status", "pending")
    assert result["revision"] == 1 and result["status"] == "completed" and result["result"]["stdout"].strip() == "Hello", result
    api(custom, status=404, token=other)
    for rev, source, expected in [(2, "print('wrong')", "wrong_answer"), (3, "print(", "compile_error"),
                                  (4, "1/0", "runtime_error"), (5, "while True: pass", "time_limit"),
                                  (6, "print(" + repr(s["problem"]["samples"][0]["expected"]) + ")", "passed")]:
        if rev > 2:
            api(path + "/draft", edit(rev - 1, source), "PUT")
        r = until(submit(rev, sample_id=0), "status", "pending")
        assert r["status"] == expected, r
    final = edit(6, "print('new final edit')")
    assert api(path + "/discuss", final)["state"] == "discussion"
    api(path + "/draft", edit(7, "overwritten"), "PUT", status=409)
    assert api(path + "/finish", edit(7, "ignored"))["source"] == final["source"]
    api(path + "/finish", final)
    report = until(path + "/report", "state", "scoring")
    assert report["revision"] == 7 and report["state"] == "complete"
    assert not report["report"]["ran_final"] and report["report"]["checks"] == ["wrong_answer"] * 3
    assert "expected" not in dumps(report["report"])
    assert api(custom)["result"] is None
    api(path + "/report", status=404, token=other)
    assert api("interviews", token=other) == []
    assert len(api("interviews")) == 1
    me = api("me")
    assert me["eligible"] and me["reset"] is None
    again = "interviews/" + api("interviews", settings)["id"]
    assert again != path
    second = api(again + "/start", dict(settings, controller=api(again + "/voice", {})["controller"]))
    assert second["state"] == "active" and second["problem"] != s["problem"]
    print("Passed admission, takeover, run outcomes, post-interview grading, privacy, quota and history.")
