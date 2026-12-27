# Create a table and import a CSV

Status: approved by the owner on 2026-12-26. Covers Linear issue SWI-9.

## Intent

A growth operator starts a table empty or from a CSV, checks and cleans the columns first, and then sees exactly what was imported and what was not.

Not included: editing, sorting, filtering, adding rows or columns, export, and importing into an existing table. Each has its own issue. The table page is read-only.

## Acceptance criteria

- [ ] A user can create an empty table or start from a CSV file.
- [ ] Before import, the user sees up to the first 10 rows and can rename or exclude columns.
- [ ] A row is rejected only when its number of values differs from the header. Blank lines are ignored.
- [ ] After import, imported and rejected counts add up to the number of non-blank rows below the header.
- [ ] Each rejected row is listed with its row number and reason.
- [ ] A file that is empty, unreadable or has no data rows creates no table and shows the reason.

## Approaches

| Approach                               | Trade-off                                                                                                        |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| **Postgres, parsed by the API (used)** | One parser decides both the preview and the import, and the worker can read the rows later. Needs Docker locally |
| Browser storage                        | No server work. The worker could never enrich the rows                                                           |
| SQLite                                 | No container. Awkward once the API and worker run on separate machines                                           |

The owner approved Postgres. The tables come from the approved lead enrichment database design: `workspaces`, `sheets`, `sheet_columns`, `sheet_rows`, `imports` and `import_rejections`. The remaining tables in that design belong to later work.

Code says "sheet", as the database does. Users see "table".

## Behaviour

1. **New table** offers a CSV file or an empty table with a name.
2. Choosing a file sends it to the API, which checks the whole file and returns the columns, the first 10 rows and the counts. Nothing is stored.
3. The user edits the table name and column names, and unticks columns to exclude.
4. **Import** sends the same file with those choices. One transaction saves everything, so a failed import leaves no table.
5. The result page shows both counts and lists every rejected row, 100 per page.

### Rules for reading a file

- UTF-8 only, with or without a byte order mark. Anything else is unreadable, and so is a file with null characters or a quote that is never closed.
- The separator is whichever of comma, semicolon or tab appears most in the header, outside quotes. Comma wins a tie.
- Windows, Unix and old Mac line endings work, even mixed in one file. Line breaks inside quoted values become `\n`.
- A line with only spaces is blank. A line that holds the separator, such as `,,`, is not blank.
- The row number is the line in the file where the row starts, counting every line from 1.
- Values are stored as written, without trimming.
- The header is the first line that is not blank.

### Choices the criteria do not mention

- A file over 25 MB, 50,000 rows or 500 columns is refused whole, with the reason. So is a file with a row of more than 10,000 values.
- Included columns need a name of 1 to 200 characters, and no two may match when case and outer spaces are ignored. At least one column must be included.
- If every row is rejected, the table is still created with 0 rows, because the file did have data rows.
- Excluded columns are never stored.

## Access

A workspace is a Clerk organization, created on its first request. The Clerk application must have Organizations enabled with membership required, so every user has one and teammates share tables. Every query filters by workspace, so another organization's table answers 404. The browser never calls the API directly. The web server forwards requests with the user's Clerk session token, so the API needs no cross-origin access.

New workspaces take `DEFAULT_MONTHLY_ALLOWANCE_MICROS`. Without it they are unlimited and the API logs a warning at start.
