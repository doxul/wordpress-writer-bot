# Report v11: fix the 4 remaining mistakes

These are report fixes only. Nothing on your site changes. The rest of v10 stays the same: the new winner rule, the couple merges, and the checks on your highlighted rows.

## 1. Pages that combine two names without "and" move out of solo groups

- Pages that name two people with no "and" go to the two-people file. Examples: "Chip Joanna Gaines" and "Joanna Chip Gaines", "Venus Serena Williams", "Spencer Heidi Pratt", "Gisele Tom Brady".
- How a page is spotted:
  - two first names that share one surname, where at least one of them is a known person on your site; or
  - two full names placed side by side.
- These pages join the matching couple group if one exists. For example, "Chip Joanna Gaines" joins "Chip And Jo" and "Venus Serena Williams" joins "Serena And Venus Williams". If no matching group exists, they form their own group.
- Real solo pages stay where they are. "Chip Gaines Net Worth" and "Venus Williams Net Worth" stay in their own groups, and so do people with a middle name, like "Tammy Faye Bakker".

## 2. Cast-member groups get the person's real name

- A group for one show cast member is named after the person's fullest name found on your site. For example, "Karen Housewives Of Potomac" becomes **Karen Huger** when a "Karen Huger" page exists. Patricia's group becomes Patricia Altschul, and Austen's becomes Austen Kroll.
- When that person's own pages are already in People, the cast-member pages are filed into that same group. So the Karen pages sit together with Karen Huger's own pages.
- The winner is the plain-name page ("Karen Huger Net Worth") when there is one. Otherwise it is the cleanest "Name From Show" title.
- If no full name exists on your site, the group is named "First name (Show)", for example "Shep (Southern Charm)". It is not given a show-first title.

## 3. Non-couples are taken out of the two-people file

- A group only counts as two people if both sides look like people.
- These are fixed:
  - **A1 And Lyrica** moves into the two-people file. A name containing a number is allowed when the other side is a person.
  - **Khan Academy Salman Khan** moves to shows/topics. Khan Academy is a company.
  - **Crown Prince Saudi Arabia** moves to People as one person, since it is one title plus a country.
  - **Ace Young** and **Big Rich** move to People. Each is one person whose group was mislabelled as two people.
  - **Blackrock And Vanguard**, **Samsung Vs Apple** and **His And Her Aphrodisiac Bar** stay in shows/topics.
- A group only gets the "Two people:" label when its winner really has two people in it.
- I go through the whole two-people file and list every group I move, so you can check them.

## 4. Final checks before delivery

- No group has only one page. No page is in two groups or two files.
- Spot checks: Chip and Joanna Gaines, Venus and Serena, Karen Huger, Southern Charm, A1 and Lyrica, Khan Academy, Ace Young, Big Rich, Denzel Washington, Kim Kardashian, and Key Upton still under Kate Upton.
- All your earlier highlighted rows are re-checked.
- I report the page and group counts for each file and list every group that moved compared with v10.

## Delivery

- `cinenetworth-people-v11-colour-coded.xlsx` + CSV
- `cinenetworth-two-people-v11-colour-coded.xlsx` + CSV
- `cinenetworth-shows-topics-v11-colour-coded.xlsx` + CSV

The formatting is the same as before.

## Technical notes

- Extend `/tmp/rep10/build_v10.py` into `build_v11.py`:
  - Add a 3-token same-surname duo rule: `[g1, g2, surname]`, where `g1 + surname` or `g2 + surname` is a known person key and `g2` is a given name (not a middle-name pattern seen as a person key itself).
  - Map these pages into the couple union-find by first-name set plus surname.
- Member groups:
  - Resolve the extra first-name tokens to a People group whose winner core starts with that first name and whose pages share the show context. Fall back to a unique full-name match on the site.
  - Re-key the member pages into that group. Name the group `First (Show)` when the name can't be resolved.
- Two-people validation:
  - Each half must be person-like: a known person key or first name, or a short alphanumeric name; NOTDUO company words are rejected.
  - Single-person groups whose winner has no separator and fails the nosep test get no `duo::` key.
  - Add `academy`, `prince`, `arabia` handling and keep the company blacklist.
- Same xl styling. Assert there are no singletons and unique URLs. Diff the group membership against v10 for the change list.
