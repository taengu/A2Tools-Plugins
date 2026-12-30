# Party Request Manager

Developer: denatril

View the Meter's pending party applications with class and role filters and
optional Combat Power sorting. Each row shows the time remaining until the
server-provided deadline. Role filters group class keys locally. Applicant
rows stay in memory and are replaced by each SDK snapshot. Folder installs show
“Name hidden” when the Meter masks a name.

Requires a Meter release with the `partyRequests` SDK from
[Meter PR #246](https://github.com/taengu/A2Tools-DPS-Meter/pull/246), documented
for Meter 2.1.33 and later. Official Meter v2.1.32 lacks the event. The panel
compares server deadlines with the Meter's server-adjusted `a2.now()` clock.
Applications received before the Meter started may be missing. Manual
rejections may remain until expiry. The Meter's live snapshots determine when
rows are removed. Immediate recruitment-close detection is unverified. Take
party actions in the game UI.
