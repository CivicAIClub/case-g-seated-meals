# Case G: Seated Meals

## What this is

A tool in Google Sheets for the school's seated meals: formal dinners where every student and the attending faculty sit at assigned round tables, and some students wait on their table. For each event it seats the faculty (with spouses and children who come along), seats every student by rules Mr. Gibbs picks and ranks, picks each table's waiter fairly across the year, checks every rule, and writes the tabs he already sends out. He reviews and edits the result by hand; the tool never has the last word.

| | |
|---|---|
| **Client** | Mr. Gibbs, Associate Head of School, Pomfret School |
| **Developers** | Christoph Ortenburg (lead developer), Abdul Hakim Al Khamisi, Lexi Godwin, Logan Lee |
| **Client meetings** | Cayden Auyang (president); Luke Ryan (vice president) |
| **Status** | 🟡 Building the first version for Candlelight, Dec 15, 2026 |

The full spec is [`docs/spec.md`](docs/spec.md). Calls made while building it are in [`docs/decisions.md`](docs/decisions.md); where the two differ, the decisions file wins.

## The problem

Mr. Gibbs builds every seating list by hand in a spreadsheet, with data sorts, shifting the table numbering each time so the lists come out different. It is slow, he can't track who has waited or who sat together last time, and he would hold more seated meals if it were easier. Earlier dinners dealt students alphabetically, which once put six juniors and one sophomore at one table, and picked waiters by the alphabet too (most waiters had last names A to G). His best method so far (September 2026) dealt each form separately, so every table had all four forms and at most 3 students from one form. That is the baseline the tool has to match or beat.

## Goal

One click turns the student export and the faculty form into table lists that meet his rules, with fair waiters tracked over the year and no repeat tablemates at back-to-back events, in the same tabs he sends today. First use: Candlelight on Tuesday, Dec 15, 2026, with the lists in his hands by Dec 8 for review.

## Stack

Google Sheets and Apps Script (plain JavaScript), pasted into the working spreadsheet. No AI, no model calls, no network, no new dependencies. Same input and same Seed, same output, every time. Tests and scripts run in plain Node 22 or newer.

## How it works

### The dashboard

The dashboard is one page for running a meal, step by step. It is the easy way to run the tool; every menu item below still works on its own. [`docs/how-to.md`](docs/how-to.md) walks Mr. Gibbs through a whole meal with pictures. It opens two ways:

- **Its own link** (a web app from the same script). **Seated Meals > Get the dashboard link** shows the link to bookmark or send. It opens in a normal browser tab, signed in with a school Google account, without opening the spreadsheet first. Each person acts with their own Google permissions, so only people who can edit the Seated Meals spreadsheet see anything. Anyone else gets a short page that says which account they are signed in with and to ask Mr. Gibbs for access.
- **Inside the spreadsheet.** **Seated Meals > Open dashboard** offers to open the link in a new tab, or to use the page right there in a box. Before the web app is set up, it opens in the box.

The top bar names the meal in progress, with a menu for **New meal** and **The year**. Under it are the meal's four steps; the one you're on is underlined in crimson:

- **Set up.** How tables are built (mix the forms, or keep groups together by advisory, sport, form, boarding or day, or gender), which tables are set, seats, faculty, waiters and assistants at each table, which forms wait, the rules in order (drag a rule, or use its handle's arrow keys), and the three faculty switches. The meal's name and date, the season and the shuffle number are under More settings.
- **People.** Who's coming, by form, and the faculty answers. Paste a list of people who aren't coming (it matches the names and asks about any it isn't sure of), or add one person by name, for this meal or every meal.
- **Seating.** **Sort**, then the room: every table with its count, a small square on a table a check names, the checks, what needs a person, and how waiting is shared out this year. Click a table to see who sits there and move someone by hand; **Find a person** finds anyone's table. **Shuffle** sorts again under the same rules for a different arrangement, and **Check again** rechecks after edits made in SM Seating.
- **Share.** **Make the lists** (a separate file with only the four lists, see below), print the By table list, and **Save this meal to the year** once the meal is final, so its seats and waiters count at the next one.
- **New meal** asks for a name and a date, and which settings to start from (this meal's, a past meal's, or the usual ones). For a lunch rotation, **Same tables as** keeps everyone at their table from a meal saved to the year and picks new waiters. Festival Chorus faculty are seated at any meal not named Candlelight. If this meal's seating isn't saved to the year yet, it asks first.
- **The year** lists every meal (an earlier one opens read-only, with its settings), how many students of each form have waited this year, and where the data comes from.

**Late answers, without sorting again.** Answers keep coming after a Sort: a faculty member answers the form, a student is added to Students, someone goes on Not coming. Seating compares who is coming with SM Seating every time it loads and says so above the room: "2 people are coming but have no seat yet" with **Seat them**, and "1 person is seated but isn't coming" with **Take them off**. The steps bar marks Seating, SM Needs you has a row for each person, and Share asks before making the lists. Seat them puts each person (with their household and guests) at a table with room, and Take them off removes their rows (a waiter is replaced by the student at that table whose turn is next). Nobody else moves: new rows go at the bottom of SM Seating, and every row already there stays as it was. A table's panel also has **Add someone** (seat a person at that table, even past its seats) and **Not coming** beside each person (take them off and add them to Not coming for this meal). Both check again right away, so Share says the lists are out of date.

On a phone, the link shows a short read-only summary of the meal in progress and a link to its lists.

Two people can have it open at once. Writing takes turns: if someone else is sorting, the page says "Someone else is sorting right now. Try again in a minute." SM Run log records the signed-in person's email, with an optional note. Changes save on their own, and the top bar says "Saved". It asks first only before something that's hard to undo, like replacing a seating or saving to the year.

The page saves only the settings you changed, so a page left open doesn't put old values back. If someone changed the same setting in the spreadsheet or another window since your page opened, nothing is saved and the page says "These settings changed in the spreadsheet since this page opened. Reload to see them." A change to a different setting is kept alongside yours.

#### How long things take

On the real data (about 350 students, with Students and Past event read through IMPORTRANGE), the aim is: opening the dashboard under 10 seconds, a click under 8, and Sort and Make the lists under 15. Each click reads each tab at most once (see "Dec 10: speed and clarity" in [`docs/decisions.md`](docs/decisions.md) for the reads per action). While the script works, the button says what's happening, like "Sorting, about 15 seconds". Most of the time goes to the IMPORTRANGE tabs, so a slow day for Google Sheets is a slow day here too.

The page is drawn from the Event, Rules and Tables tabs and saves into them, so the page and the tabs always agree. Someone who would rather type into the tabs still can, and the page shows what they typed the next time it opens. Saving changes only the cells for what was picked; notes, extra rows and the other tabs are left alone. People marked as not coming go into Not attending, and a seat kept on Seating goes into Locked seats, the same tabs as before. Meals are listed in one more tab the program keeps, SM Meals.

The page loads nothing from the internet and talks only to this spreadsheet's own script.

#### Getting the link (once)

1. In the spreadsheet: Extensions > Apps Script. Code.gs should hold the paste file (see Running it, below). Save.
2. Deploy > New deployment. Next to "Select type", click the gear and choose **Web app**.
3. Execute as: **User accessing the web app**. Who has access: **Anyone within** the school's domain. Deploy.
4. Google shows its permission screen (below). Allow it.
5. Reload the spreadsheet and choose **Seated Meals > Get the dashboard link**. Bookmark that link and send it to anyone who runs the meals. This step also tells the web app which spreadsheet to open, so do it once before anyone uses the link.

If the link the menu shows doesn't open, copy the Web app URL from Deploy > Manage deployments instead.

#### Updating the code without changing the link

1. Paste the new paste file over everything in Code.gs and save. The menu in the spreadsheet uses the new code right away; the link doesn't yet.
2. Deploy > **Manage deployments**. Pick the web app and click Edit (the pencil).
3. Version: **New version**. Deploy.

The link stays the same, so bookmarks keep working. Don't use Deploy > New deployment again for an update: that makes a second, different link.

#### What the permission screen says, and why

The script no longer has `@OnlyCurrentDoc`. That line limits a script to the spreadsheet it is in, but the web app has no open spreadsheet: it opens the Seated Meals spreadsheet by its ID, and making the lists for a meal creates a separate spreadsheet. So the first time each person runs this version, Google's permission screen asks for more than before, roughly:

- "See, edit, create, and delete all your Google Sheets spreadsheets": to open the Seated Meals spreadsheet from the link, and to create and update each meal's lists file.
- "Display and run third-party web content in prompts and sidebars inside Google applications": to show the dashboard in a box inside the spreadsheet.
- "See your primary Google Account email address": to write who sorted in SM Run log, and to show the account on the page.

Google words the first one this broadly because it can't name one file in advance. The script itself only opens the spreadsheet whose ID it saved and the lists files it makes, and the safety test checks that in the code. It has no Drive, Gmail or internet access, so it can't share, email or send anything anywhere. In a personal account (like the practice run below) Google first warns that it hasn't verified the app; that's expected for a script you pasted yourself.

#### Sharing a lists file

The main spreadsheet holds student data and faculty answers, so it's shared only with the people who run the meals, with edit access. The lists are a separate file. On Share, **Make the lists** creates "<meal> <year> Seating" (for example "Candlelight 2026 Seating") in the Drive of the person who pressed it, with only the four lists (By first name, By form, By table and Faculty) and only their columns: names, form, table, role and guests. Each list has a crimson header row that stays put when you scroll, light paper-colored bands, and the table numbers in bold.

To share it: click **Open**, then **Share** in the file's top right corner, and add the people or groups who need it as **Viewers**. Or, under General access, pick the school and Viewer, then copy the link and send it. Press **Update the lists** after any change, and the same file is rewritten, so a link already sent keeps working. If someone else presses Make the lists and can't open the earlier file, a new file is made in their Drive and the page says to share it again. The script never shares or emails anything itself.

#### If the dashboard says to open it in a window signed in to your school account only

Google's message is "a server error occurred while reading from storage. Error code PERMISSION_DENIED" or "Authorization is required". The browser is signed in to more than one Google account, and the school account isn't the first one. This is a long-standing Google limit on pages served by Apps Script, and nothing in the script can change it. Open the link in a Chrome window or profile signed in to the school account only, or in an Incognito window. The menu items and the tabs are not affected, so Sort, Check again and typing into Event and Rules work either way.

### The menu

Everything is under the **Seated Meals** menu in the spreadsheet. Each menu item first creates any missing setup tab (Event, Rules, Tables, Not attending, Locked seats, Seating history, Waiter history) with its defaults; it never overwrites one that exists. Every message says what happened and what to do next.

**Open dashboard** and **Get the dashboard link.** See The dashboard, above. Every menu item also saves this spreadsheet's ID (the only thing the script keeps in Script Properties), so the dashboard's own link knows which spreadsheet to open.

**Sort.** Reads Students, Faculty, Faculty list, the setup tabs and the history tabs. If SM Seating exists it first asks whether to replace it (rows in Locked seats stay put), then asks who is running it and why, for SM Run log (which also records the signed-in email); Cancel changes nothing. Then: who's coming (the current season's students minus Not attending, and the faculty who answered Yes and aren't in the Festival Chorus), locked seats, the faculty (anyone bringing family first, each the only faculty at their table, then new faculty each with a mentor, then colleagues who asked for each other, then everyone else, close to Adults per table at every table), the students (Mixed deals each form across the tables; Together keeps a group at the same tables), better seats (swaps that improve the rules by rank), and waiters. It writes SM Seating, the four shared tabs, SM Check and SM Needs you, and adds a row to SM Run log. Ties are broken by a fixed shuffle from the Seed, never by the alphabet.

**Sort again with a new shuffle.** Adds 1 to the Seed in Event and runs Sort with the same two questions. This is how to get a different arrangement under the same rules.

**Check again.** For after someone edits SM Seating by hand (change the Table or Role column). It reads SM Seating as the truth, checks every hard limit and rule, and rebuilds SM Check, SM Needs you and the four shared tabs. It never moves anyone.

**Save this event to history.** After the dinner (or once the list is final), adds every seated student and faculty member to Seating history and every waiter and assistant to Waiter history, with the Event name and Date. If that event is already there, it asks before replacing it.

**Add a past event to history.** So the tool knows who waited and who sat together before it existed. Paste one past seating list into a tab named Past event: one row per person, with a Name column (or first and last name columns, which it joins) and a Table column, and optionally Email and Role or Waiter. Roles W and Waiter count as the waiter; AW, A, Asst and Assistant as the assistant. A table and a role in one cell ("12 W") work too. It asks for the event's name and date, then matches each row to Students (then to the faculty) by email, or by name: shown first name and last name, legal first name and last name, the two in either order, then last name and first initial. Rows that match nobody or more than one person go to SM Needs you with the closest names. Rows that match nobody are expected for people who graduated or left; for anyone still at the school, type their email into the Past event row and run it again (it asks before replacing).

**Make practice data.** Fills a blank spreadsheet with an invented school (about 350 made-up students in the real export's layout, answers to the faculty form in its real layout, a Faculty list, absences, and a past dinner), so anyone can try the tool. It refuses to run if Students or Faculty has any data.

### Hard limits (never broken, and not on the Rules tab)

Everyone coming gets exactly one seat; no table holds more people than its Seats; every table in use gets at least one adult when there are enough; household members and guests sit at their faculty member's table; locked seats are honored.

One more check is a warning, not a hard limit: a faculty member bringing family (guests, or a faculty spouse) is the only faculty at their table. Sort keeps it whenever there are enough tables. Locked seats and hand edits can override it, and SM Check says where. Set "Faculty bringing family" in Event to Shared to turn it off.

### Rules (the Rules tab: turn on or off, change values, reorder ranks; rank 1 matters most)

1. **At least this many forms at each table** (3, Mixed sort only).
2. **At most this many students from one form at a table** (3, Mixed sort only).
3. **Nobody sits with a tablemate from the last event.** "The last event" is the latest date in Seating history before this event.
4. **Each table has a student who has waited before**, so no table of new students is left with nobody to show them how.
5. **Split groups sit at neighboring tables** (Together sort only). Neighbors are consecutive numbers in the same row of the room.
6. **Gender mixed: no table with exactly one student of a gender** (off by default; counts Female and Male; needs a Gender column).
7. **Boarders and day students mixed at every table** (off by default; needs a BoardingDay column).
8. **Students not at the same table number as last event.**
9. **Faculty not at the same table number as last event.**

A rule that needs data that isn't there (no history yet, no Gender column) is skipped, and SM Check says why. When two rules conflict, the higher-ranked one wins.

### The tabs

- **Filled in by people (the program never writes them):** Students, Faculty, Faculty list (optional), Past event (optional).
- **Setup (edited by people):** Event (event name, date, sort, seats, adults, waiters and assistants per table, which forms wait, Seed, column keywords), Rules, Tables (the 47 tables of the dining hall in rows A to E, which are in use, seats), Not attending, Locked seats, Seating history, Waiter history.
- **Written by the program:** SM Seating (the working list, one row per person), the four shared tabs SM By first name, SM By form, SM By table and SM Faculty (only names, form, table, role and guests), SM Check and SM Needs you (for the person running it), SM Run log (one row per Sort).

## The faculty form

Mr. Gibbs sends the faculty one Google Form, "Seated Meal - Faculty Preference Form". Its responses tab is the Faculty tab. The tool reads these questions, each found by a keyword in its header, so small rewordings don't break it:

1. **Email Address** (added by the form). This is how an answer is joined to Faculty list and to history. If the form lets people type their email, typos happen: an answer whose email isn't on Faculty list is matched to the list by last name and first initial, the list's email is kept, and SM Needs you says so. If the name fits nobody, or more than one person, they are seated as typed and SM Needs you asks a person.
2. **Faculty Last Name, First Initial.** Only used for matching and when there is no Faculty list. With a Faculty list, the list's full name is shown everywhere.
3. **Do you participate in Seated Meals?** YES or NO. Blank or YES means coming. People who answer NO skip the rest.
4. **Are you participating in the Festival Chorus at Candlelight?** YES means they eat early and get no seat. Event "Festival Chorus" is Don't seat for Candlelight. New meal sets it to Seat for any meal not named Candlelight (the switch is on Set up). The finish message says how many were left out.
5. **How many family guests will join you?** One of five choices:
   - **No Guests.** No seat held. They go on to questions 7 and 8.
   - **My faculty spouse will join me.** No guest seat. The form doesn't ask who, so the spouse is the one other faculty member with the same last name, and the two are a household (same table). If nobody else has that last name, or more than one does, SM Needs you asks a person; adding both to Locked seats at the same table seats them together. A same-last-name colleague on Faculty list who didn't answer is seated with them, and SM Needs you says so in case the two are not related. One who answered NO, or who is in the Festival Chorus, is not seated.
   - **1 non-faculty family member** or **2 non-faculty family member.** That many seats at their table. The form doesn't ask for names, so the lists show "Guest of <name>".
   - **Other.** No seat is held, and SM Needs you shows what they wrote in question 6. To hold seats, type a number over the guest answer in their Faculty row (for example 3) and Sort again.
6. **OTHER Please describe your needs.** Shown in SM Needs you, word for word.
7. **Please list up to three colleagues you'd enjoy sitting with.** Full names, last names alone, first names alone, or "Last, First" all match. A first name alone needs Faculty list, since the form itself only asks for a first initial. The question is required, so "None", "N/A", "No preference", "Anyone" and the like ask for nobody. Unknown names, and a last name two faculty share, go to SM Needs you.
8. **Are you new to Pomfret this year, or would you be glad to sit with a colleague who is?** "I am new to Pomfret" is seated with someone who answered "Please pair me with a new member of the faculty". "I prefer to sit with family or a veteran colleague" is neither.

The form skips questions 7 and 8 for anyone bringing family, because a person bringing family doesn't also share the table with a colleague. The tool follows the same rule: they are the only faculty at their table (see Hard limits above).

Someone who writes in question 6 or 7 that they won't be there ("I will be on paternity leave", "N/A, I will be on my honeymoon", "Traveling that week, sorry", "out of town", "will miss Candlelight") is left out of this meal by default, even if they answered YES. The dashboard's People step lists them under "Not coming, from what they wrote" with their words, and **Seat them anyway** seats them at this meal (the next meal leaves them out again). SM Needs you says so too. If they answered twice and only the earlier answer says they won't be there, that still counts, and the date of that answer is shown. "Eating early for rehearsal" and "out of town guests" don't count.

The form is a list of preferences for the year, not a sign-up for one dinner. For each dinner, list anyone who can't come in **Not attending**.

The first draft of the form (questions "Your name", "Will you attend this seated meal?", "Will a spouse, partner or child join you? If so, who?" and "How many seats should we save for your guests?") is still read the same way as before, so an older responses tab keeps working.

## Running it

### Practice run, in a scratch spreadsheet

1. Create a blank Google Sheet.
2. Extensions > Apps Script. Delete what's in Code.gs and paste the whole of [`paste-into-apps-script/SeatedMeals.gs`](paste-into-apps-script/SeatedMeals.gs). Save.
3. Reload the spreadsheet. A **Seated Meals** menu appears.
4. Seated Meals > **Make practice data**. The first run asks for permission: Review permissions, pick your account, Advanced, Go to the project (unsafe), Allow. It's your own script; Permissions, under The dashboard above, says what the screen asks for and why. You should see Students, Faculty, Faculty list, Not attending, Past event and the setup tabs.
5. Seated Meals > **Add a past event to history**, name "Practice dinner B", date 2026-11-10. It says how many rows matched; SM Needs you lists the two planted rows that don't (a misspelled name and a student who doesn't exist).
6. Seated Meals > **Open dashboard** and press **Sort**. Or use Seated Meals > **Sort**, which asks who is running it and why in a box. It says how many students and faculty it seated. Read **SM Check** (every row should be Pass or Not checked) and **SM Needs you** (the planted data problems: a student with no email, a duplicate row, faculty who didn't answer, and so on). Look at one table in **SM By table**: two faculty, then about seven students from at least three forms, one Waiter and one Assistant.
7. In **SM Seating**, change one student's Table to another table and run **Check again**. SM Check still passes (or flags the table if you made it too full), and the shared tabs follow your edit.

### Real run, in the school's Google account

1. Make the working spreadsheet in the school account.
2. Download Mr. Sheehan's student file as CSV (File > Download > CSV) and import it as a tab named **Students** (or copy the tab in). Never edit the original export.
3. Link the faculty form to the working spreadsheet, so late answers show up on their own: in the form, Responses > Link to Sheets > Select existing spreadsheet, pick the working spreadsheet, then rename the new tab to **Faculty**. If that isn't possible, copy the responses tab in as **Faculty**. Add Mr. Gibbs's faculty list as **Faculty list** (columns Name and Email, and AdvisorGroup if there is one). The form only asks for a last name and first initial, so the Faculty list is where the full names on the printed lists come from.
4. Paste the script the same way as the practice run, reload, and run any menu item once to create the setup tabs. Then get the dashboard link (The dashboard > Getting the link, above).
5. On the dashboard's **Set up** (or in the **Event** and **Tables** tabs), set the meal's name and date, how tables are built, which forms wait, and which tables are set. Festival Chorus faculty aren't seated at Candlelight; New meal seats them at any other meal. On **People**, paste or add everyone who isn't coming (they go into **Not attending**).
6. Add the last two dinners with **Add a past event to history**, one at a time. For each one, make a **Past event** tab from his file: one row per person, with a Name column (or first and last name columns), Table, and Role if the file has one. Put the faculty rows under the students. Rows for people who graduated or left won't match, and that's expected.
7. **Sort** (on Seating, or from the menu). The finish message names the season it used ("Students: used ..."); if the winter rosters are only partly in, set Season in Event to "Fall 2026 - 2027" and Sort again. Read **SM Check** and **SM Needs you**.
8. Move people by hand if needed: click a table on Seating, or edit **SM Seating** and press **Check again**.
9. On **Share**, **Make the lists** and share that file (The dashboard > Sharing a lists file, above). Never share the main spreadsheet beyond the people who run the meals.
10. After the dinner (or once the list is final), **Save this meal to the year** on Share, or **Save this event to history** from the menu. For the next meal, choose **New meal** in the top bar.

To get help from someone outside the school, describe the problem with made-up names. Never paste real names, tables or exports anywhere else.

## Student data

This repository is public. Nobody working on the code sees the real data. The real run happens in Google Sheets, in the school's account, by a person. The student list is a Google Sheet that Mr. Gibbs and Mr. Sheehan built, which updates itself every hour: one row per student per season, with the headers FirstName, Nickname, LastName, Email, YOG, SchoolYear, TeamSeason, TeanName, AdvisorGroup, Gender, BoardingDay. Columns are found by a keyword in their header, so a renamed header only needs a "Column:" row in Event. The tool uses school email as the ID, keeps only the current season's rows, and names the forms from YOG and SchoolYear.

Everything in this repository is built and tested with made-up people only ("Avery Testwood", emails at @example.org). Never commit real names, tables, emails or exports, and never put a sheet link or spreadsheet ID in the repo.

## Setup from a fresh clone

```sh
git clone https://github.com/CivicAIClub/case-g-seated-meals.git
cd case-g-seated-meals
npm test          # all tests, Node 22 or newer, nothing to install
npm run demo      # the whole flow on practice data; writes demo-output/*.csv and prints SM Check
npm run bundle    # rebuilds paste-into-apps-script/SeatedMeals.gs after changing core/ or apps-script/
npm run preview   # the dashboard on http://localhost:8787 with practice data, no Google account needed
```

`npm run preview` runs the page in your browser against the fake spreadsheet the tests use, loaded with fresh practice data. Add `?state=empty` (nothing sorted), `?state=sorted`, `?state=problems` (a hand edit that breaks a check) or `?state=late` (answers that came in after the Sort: two people to seat, one to take off). `/kit` shows every part of the page's look (the colors, type, buttons, sections, the room map and so on) in one place. Other options: `?as=someone@example.org` to be a person without access, `?fail=accounts` for the multi-account card, `?delay=2000` to see the loading state, `?view=seating` to start on a step. It never touches Google. To save one screenshot, run `node scripts/screens.cjs 'seating=/?state=sorted&view=seating'`; `node scripts/walkthrough.cjs` walks a whole year (Candlelight, an advisory dinner, a same-tables lunch) and saves every picture in `docs/screens/`. Both start their own preview and use Playwright if the computer has it (it is not one of the repo's dependencies).

There are no dependencies and no environment variables, so there is no `.env.example` yet. Add one the moment a credential or ID is needed.

## Repository layout

```
case-g-seated-meals/
├── core/                      ← the logic, no Sheets calls (shared by Apps Script and the tests)
│   ├── read.js                ← reading every tab: column keywords, students, faculty, settings
│   ├── seat.js                ← Sort steps 1 to 8, the rules and the checks
│   ├── history.js             ← the last event, waiting this year, the past-event importer
│   ├── output.js              ← the rows for every SM tab and the finish messages
│   ├── practice.js            ← the practice data generator
│   ├── panel.js               ← the dashboard's settings: tabs to page, and page to cells
│   ├── attendance.js          ← People: pasted lists, Not coming, who can wait
│   ├── moves.js               ← moving and keeping seats by hand in SM Seating
│   ├── late.js                ← late answers: who has no seat or isn't coming, seat them or take them off
│   ├── meals.js               ← SM Meals, New meal, Same tables as, the year
│   └── lists.js               ← each meal's lists file and the print list
├── apps-script/
│   ├── Main.gs                ← the menu, the web app (doGet, SM_api), handlers and write helpers (the only file that touches Sheets)
│   ├── dashboard/             ← the dashboard page, joined into the paste file by npm run bundle
│   │   ├── index.html         ← the frame: which files go in, in order
│   │   ├── styles.css         ← every style: colors, sizes and each component and screen
│   │   ├── app.js             ← shared parts: components, the top bar and steps, saving, messages, the one call to the script
│   │   └── views/*.js         ← one file per screen (Set up, People, Seating, Share, New meal, The year)
│   └── *.gs                   ← generated copies of core/ (npm run bundle)
├── paste-into-apps-script/
│   └── SeatedMeals.gs         ← generated: the one file to paste into the Apps Script editor (the page rides inside it)
├── scripts/
│   ├── build-apps-script.cjs  ← npm run bundle
│   ├── demo.cjs               ← npm run demo
│   ├── preview.cjs            ← npm run preview (and preview-kit.js, the /kit page); never in the paste file
│   ├── screens.cjs            ← one screenshot of the preview
│   └── walkthrough.cjs        ← a whole year in the preview, saving docs/screens/
├── tests/                     ← npm test (node:test), with a fake spreadsheet in tests/helpers/
├── docs/
│   ├── spec.md                ← the build spec (never rewritten)
│   ├── decisions.md           ← calls made while building
│   ├── how-to.md              ← running a meal, for Mr. Gibbs
│   └── screens/               ← the walkthrough's pictures of the dashboard
├── .cursor/rules/             ← committed Cursor rules (workflow and project context)
└── .github/                   ← pull request template, CODEOWNERS, CI (npm test, demo, bundle check)
```

## Working on this repo

- Branch from `main` as `feature/<short-description>`, `fix/<short-description>`, or `chore/<short-description>` (lowercase, hyphens).
- Every change goes through a pull request with at least one approval. `main` cannot be pushed to directly.
- After changing `core/` or anything in `apps-script/`, run `npm run bundle` and commit the paste file; CI checks it is current.
- To look at the dashboard while changing it, run `npm run preview` and reload the page after each change (it rebuilds on its own).
- The dashboard follows Pomfret's look: crimson, paper and ink, Didot for big words and Avenir for the rest, square corners and no shadows. Every color, font and size is a token at the top of `styles.css`; use a token rather than writing a color anywhere else. `npm run contrast` checks that each text color is readable on its backgrounds, and `tests/look.test.cjs` checks the rest.
- Never commit secrets. Put real values in a gitignored `.env`; list variable names with placeholders in `.env.example`.
- Cursor rules for this project are committed in `.cursor/rules/`. You do not need to paste anything into your IDE settings.
- The full Git walkthrough for beginners is the club's **[Developer Onboarding Guide](https://github.com/CivicAIClub/docs/blob/main/developer-onboarding.md)**.

## Definition of done (Phase 1)

- The tool seats the real Candlelight lists in the working spreadsheet.
- SM Check passes, or every failure has a one-sentence explanation for Mr. Gibbs.
- Waiters are picked fairly, with history recorded.
- `npm test` passes in CI, including the safety test.
- Mr. Gibbs has the lists to review by December 8, 2026.

## Contributors

- **Christoph Ortenburg:** lead developer
- **Abdul Hakim Al Khamisi, Lexi Godwin, Logan Lee:** developers
- **Cayden Auyang:** president; set up this repository and leads the client meetings
- **Luke Ryan:** vice president
