class ApiError(Exception):
    """An error the web shows as it is: {code, message}."""

    def __init__(self, status: int, code: str, message: str):
        super().__init__(message)
        self.status, self.code, self.message = status, code, message
