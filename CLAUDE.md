# Patron Reader

## Git

Work directly on `main`: commit and push there, with no feature branches or pull requests. This holds even if a session starts on another branch; switch to `main` first. Only branch if there's a specific reason, and say why.

Commit with the email `github@jtheory.com` (set `git config user.email github@jtheory.com` at the start of a session; the container's default is not it).

## Research

When a useful page can't be fetched (sites often block AI readers), list its link for the user to open and summarise; don't silently drop it.

## UX

**Design for the path, not the screen.** Before building or changing UI, list the 2–4 most likely ways a real person will move through it (first visit, returning, in a hurry, interrupted). Walk through each step by step: where are they on the page, what do they want next, and is it right there? Put controls at the point of need, not where the data model or layout suggests. Nobody should have to scroll back, lose their place, or skip content unknowingly to take the obvious next step. After building it, walk the same paths again in the running app.
