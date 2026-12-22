Open a second terminal. The header `session` says who is asking.

**Ben views the invoices.** This works:

```sh
curl -H "session: ben-session" http://localhost:3000/invoices
```

```json
[{"id":"1","total":120}]
```

**Ben deletes an invoice.** This is refused with status 403:

```sh
curl -X DELETE -H "session: ben-session" http://localhost:3000/invoices/1
```

```json
{"code":"MISSING_PERMISSIONS","message":"You do not have the required permission.","missing":{"invoices":["delete"]}}
```

**Ada deletes an invoice.** This works:

```sh
curl -X DELETE -H "session: ada-session" http://localhost:3000/invoices/1
```

```json
{"deleted":"1"}
```

Without the header, the answer is `UNAUTHENTICATED` with status 401.

In Windows PowerShell 5, write `curl.exe` in place of `curl`.
