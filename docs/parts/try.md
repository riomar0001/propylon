Open a second terminal. Start without a session to confirm the guard runs before the handler. The response should be `401 UNAUTHENTICATED`.

```sh [Terminal]
curl -i http://localhost:3000/invoices
```

The next requests use a local demo header. Compare the results while changing just the action or the user.

### Viewer lists invoices (200 OK)

```sh [Terminal]
curl -H "session: view-demo" http://localhost:3000/invoices
```

```json [Response]
[
  {
    "id": "1",
    "total": 120
  }
]
```

### Viewer tries to delete invoice #1 (403 Forbidden)

The Viewer role allows reading invoices but lacks the delete permission, so the delete handler never runs.

```sh [Terminal]
curl -X DELETE -H "session: view-demo" http://localhost:3000/invoices/1
```

```json [Response]
{
  "code": "MISSING_PERMISSIONS",
  "message": "You do not have the required permission.",
  "missing": {
    "invoices": [
      "delete"
    ]
  }
}
```

### Administrator deletes invoice #1 (200 OK)

Send the same request with the administrator’s session.

```sh [Terminal]
curl -X DELETE -H "session: admin-demo" http://localhost:3000/invoices/1
```

```json [Response]
{
  "deleted": "1"
}
```

The demo returns the requested ID to confirm that the handler ran. It does not delete a stored record.

In Windows PowerShell 5, write `curl.exe` in place of `curl`.
