# Agreements

One file per version, each complete on its own. The file name is the version: `DL-2026.3.md`.

**A version that has gone live is locked.** Its text is saved in the database the first time the server
starts with it, and bookings point to that saved text. If its file changes afterwards, the server refuses
to start and tells you what to do. A version that has never been live is a draft: change it as you like
and refresh `/staff/agreement` to see it.

## To change the wording

1. Copy the newest file and give the copy a new name, such as `DL-2026.4.md`.
2. Edit the copy. Read and print it at `/staff/agreement`, which always shows the newest version.
3. When your advocate has approved it, set `liveAgreement: 'DL-2026.4'` in `Server/content/rules.ts` and restart.

New clients then accept the new version. Everyone else keeps the one they accepted.

## Layout

Plain text only. Leave an empty line between clauses.

```
Effective: 16 December 2026

# Summary

## A short title
One paragraph in plain words.

# Agreement

## 1. The lease

1.1 The first clause.

1.2 The second clause.

# Questions for the advocate

- Optional, and only staff see it. It is not part of the agreement.
```

Number every section and clause in order. A gap or a repeat is reported with its line number.
