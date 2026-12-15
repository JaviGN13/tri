from tri.db import session


def test_init_db_runs_setup_once_per_database(tmp_path, monkeypatch):
    calls = []
    monkeypatch.setattr(session, "_migrate", lambda eng: calls.append(str(eng.url)))
    monkeypatch.setattr(session, "_initialised", set())
    url = f"sqlite:///{tmp_path / 'a.db'}"
    session.init_db(url)
    session.init_db(url)
    assert len(calls) == 1
    session.init_db(f"sqlite:///{tmp_path / 'b.db'}")
    assert len(calls) == 2
