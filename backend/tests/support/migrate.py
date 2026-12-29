"""The migration runner tests' fake connection (#927)."""


class _FakeCursor:
    def __init__(self, log: list[str]):
        self.log = log

    def execute(self, sql, params=None):
        self.log.append(sql if isinstance(sql, str) else str(sql))

    def fetchall(self):
        return []

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


class _FakeConn:
    """Records executed SQL; no pending migrations so run() short-circuits."""

    def __init__(self):
        self.log: list[str] = []
        self.commits = 0
        self.notice_handlers: list = []

    def cursor(self):
        return _FakeCursor(self.log)

    def commit(self):
        self.commits += 1

    def add_notice_handler(self, handler):
        """run() also routes server NOTICEs to the operator's terminal.

        The real argument is a psycopg.Connection, so the double has to carry
        this too — without it run() raises AttributeError before it ever
        reaches the ledger, and these tests fail for a reason that has nothing
        to do with maintenance_work_mem.
        """
        self.notice_handlers.append(handler)
