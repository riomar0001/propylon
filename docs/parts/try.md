Open a second terminal. Each request sends a demo session so the server can identify the viewer or administrator.

### Viewer lists invoices (200 OK)

```sh
curl -H "session: view-demo" http://localhost:3000/invoices
```

```json
[
  {
    "id": "1",
    "total": 120
  }
]
```

### Viewer tries to delete invoice #1 (403 Forbidden)

The Viewer role allows reading invoices but lacks the delete permission, so the invoice stays in the database.

```sh
curl -X DELETE -H "session: view-demo" http://localhost:3000/invoices/1
```

```json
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

```sh
curl -X DELETE -H "session: admin-demo" http://localhost:3000/invoices/1
```

```json
{
  "deleted": "1"
}
```

Without the header, the answer is `UNAUTHENTICATED` with status 401.

In Windows PowerShell 5, write `curl.exe` in place of `curl`.
