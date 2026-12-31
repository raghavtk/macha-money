# Macha Money

A live party quiz for 3 or 4 teams, run from one Windows laptop. The TV shows the game, the host screen shows the answers and controls, and each player's phone is a buzzer.

There are three ways to run it:

| | On the laptop | On Cloudflare | On any website |
| --- | --- | --- | --- |
| Phone buzzers | Yes, on one Wi-Fi | Yes, from anywhere | No. Use BuzzIn or raised hands |
| Internet | Not needed once installed | Needed all night | Needed to open or refresh the pages |
| Where the questions go | Nowhere | Your Cloudflare account | Nowhere |

The next section is for the laptop. For the others, see [Put it on Cloudflare](#put-it-on-cloudflare) and [Put it on any website](#put-it-on-any-website).

## Start the game

1. Install [Node.js](https://nodejs.org) 22 or newer, then run `npm install` in this folder. You do this once per laptop, with internet.
2. The questions for the night are already in the `content` folder, answers included, so keep this repository away from the players. To use others, change them as described in [Change the questions](#change-the-questions).
3. Run:

   ```powershell
   node server.js
   ```

4. Open the links it prints:

   | Screen | Link | Where |
   | --- | --- | --- |
   | TV | `http://localhost:2027/tv` | A browser window on the TV |
   | Host | `http://localhost:2027/host` | A browser window on the laptop |
   | Phones | The code on the TV | Players scan it |

5. In Windows, press `Win`+`P` and choose **Extend**. If you choose **Duplicate**, the room sees the host screen and every answer.
6. Click once on the TV page. This turns on full screen and sound. Click it again if you ever reload that page.

Leave the PowerShell window open. If it closes, run the command again: the game comes back exactly where it was. A Rapid Fire clock comes back stopped, so you can resume it when the team is ready.

## Connect the phones

1. Join the laptop and the phones to the same Wi-Fi.
2. If Windows asks whether Node.js may use the network, tick **both** Private and Public, then choose **Allow**. If you choose Cancel, phones cannot connect.
3. Scan the code on the TV and pick a team. Any number of phones can join a team.

If the code does not open on a phone:

- Check that the phone is on the same Wi-Fi and not on mobile data.
- On the host screen, open **More** and try another address.
- Some routers stop devices from seeing each other, which is common on guest networks. Use a phone hotspot for the laptop and all the phones instead.

To host from your own phone, open **More** on the host screen and scan the code there. Keep that code off the TV, because it opens the answers.

## Play without the phone buzzers

This works on the laptop and on Cloudflare. On the host's start screen, set **Phone buzzers** to **Off**. During a game, the same switch is under **More**. It removes the buzzers from every screen at once: the TV hides the code and only shows the questions, and the phone page says to watch the TV. You can turn them back on at any time.

Use another buzzer, such as a [BuzzIn.live](https://buzzin.live) room, or raised hands. Then press the number of the team that was first, so the game can keep score. In a stakes round, teams write their stake on paper, and you type it on the host screen. The stakes round needs no buzzer, because every team answers.

## Put it on Cloudflare

This puts all three screens and the phone buzzers on the internet. The free plan is enough for a party.

1. Create a [Cloudflare](https://dash.cloudflare.com/sign-up) account.
2. In this folder, run these one at a time. The last one asks you to make up a host code of 8 or more characters.

   ```powershell
   npm install
   ```

   ```powershell
   npx wrangler login
   ```

   ```powershell
   npx wrangler deploy
   ```

   ```powershell
   npx wrangler secret put HOST_CODE
   ```

3. Open the address it printed with `/host` at the end, and type the host code.
4. Choose your `content` folder. The questions go to your Cloudflare account, not to this repository.
5. Follow the link to the TV page, and drag it to the TV.

| Screen | Address | Who can open it |
| --- | --- | --- |
| Players | The address itself | Anyone with the code on the TV, which is inside the QR code |
| TV | `/tv` | Anyone with the host code |
| Host | `/host` | Anyone with the host code |

If you change the questions, choose the folder again. The game survives a refresh, a lost connection and a new deploy.

To try this version without putting it online, save `HOST_CODE="something-long"` in a file called `.dev.vars`, then run `npx wrangler dev`.

## Put it on any website

The `public` folder is a complete website that needs no server, so GitHub Pages, Netlify and Vercel can all host it. Publish that folder as it is, with no build step. Buzzers need a server, so this version does not have them.

1. Open the website on the laptop, then open **Host screen** and **TV screen** in the same browser. The host's tab runs the game, and the TV's tab follows it.
2. On the host screen, choose your `content` folder. The questions stay in that browser and are never uploaded, so the website never holds an answer.
3. Drag the TV window to the TV and click it once.

Refreshing either page brings the game back. Do not use a private window or clear the browser's data during a game, because that is where the game is saved.

## Keys on the host screen

| Key | What it does |
| --- | --- |
| `Space` | The big yellow button, such as **Open the buzzers** or **Back to the board** |
| `1` to `4` | That team buzzed first |
| `R` / `W` | Right / Wrong |
| `A` | Reveal the answer |
| `B` | Back a question, in Rapid Fire |
| `U` or `Ctrl`+`Z` | Undo |
| `M` | Sound on or off |

The keys work while the host window is the one you last clicked.

## How a game runs

The order comes from `rounds` in `content/show.json`. As planned: board 1, board 2, the last stakes, which knocks out last place, and Rapid Fire as the finale.

- **Buzzers:** they are locked when a question goes up. The host reads it out, then opens them for everyone at once. A question's clock also starts then. For a question that is read out as a story, open them first, so teams can buzz while you read.
- **Boards:** the first team to buzz answers. Right adds the points. Wrong takes them away, locks that team out of the clue and opens it for a steal straight away.
- **Stakes:** every team stakes points in secret, before it knows anything about the question, not even a category. With phone buzzers, two phones on a team each lock in a stake, and they must match. If they don't, both phones say **Not matching** and the team enters it again. A team with fewer than two phones tells the host, who types its stake, and what the host types counts as locked in. Once the stakes are in, the question goes up and there are no buzzers: every team says its answer out loud, one after another, and the host marks each one **Right** or **Wrong**. For things to put in order, the host can also tap in the letters a team says, to see how many are in the right spot. Nothing is won or lost yet, and the TV only shows who has answered. Then the TV reveals the answer, stop by stop for an order, and **Show who won their stakes** settles every team at once: right wins its stake, wrong loses it. A team can stake up to its whole score, or up to `minimumMaxStake` if its score is lower than that.
- **Knock-out:** after a stakes round with `knockOut` on, the host sends the team in last place out of the game. If teams tie for last, the host chooses. The host can also keep everyone in. Two teams always reach the finale, so with three teams nobody goes out after the second stakes round.
- **Rapid Fire:** played like a survey show. Every team answers the same questions, one team at a time, against its own clock, lowest score first. Tonight teams send their answers to Tushar on WhatsApp, with the question number, and say "next" out loud to move on. The TV shows the question the host is on. **Next** and **Back** move between questions, so a team that passes can come back to one. Type in what each team said on the host screen, during its turn or after. The box suggests the survey's answers, and a match ignores upper and lower case, spaces and punctuation. Anything that is not word for word on the survey scores 0, unless the host taps one of the **Count it as** buttons under it, which put the likely survey answers first. While a team plays, the host screen shows what the teams before it said, and marks a repeat, so you can tell them. Once every team has played, **Start the reveal** goes question by question: one team's answer, then the points the survey gave it, then the next team's. The points go on the scores as they come out. Each answer scores the survey's number for it, so a team's total is the sum of its matches. With `fromZero` on, as it is for tonight, the two finalists start Rapid Fire on 0, and whoever scores more in it wins.

Every host action can be undone, one step at a time, up to 80 steps back. The undo button says what it will undo. To correct a score, click the team's score on the host screen.

## Change the questions

Everything is in the `content` folder. Save a file, and the game picks up the change straight away.

| File | What it holds |
| --- | --- |
| `show.json` | The name of the show, and the rounds in order |
| `categories/<id>.json` | One category: its questions, easiest first, and its backups |
| `stakes.json` | The questions for the stakes rounds. A question's `category` is optional, and only the host sees it. An `order` question can have `itemsAsShown`, the names in the order the TV shows them. Without it, they are shuffled |
| `rapid-fire.json` | The survey questions for Rapid Fire |

### Move a category to another board

In `show.json`, each board lists its categories by file name. Move the name to the other board's list:

```json
{ "type": "board", "name": "Board 1", "points": [100, 200, 300, 400, 500], "categories": ["capital-cities", "street-food"] }
```

Points belong to the board, so the category takes on the values of its new board. A category that is on no board stays in the folder, ready to use later.

### Add or replace questions

A category file looks like this:

```json
{
  "title": "Capital Cities",
  "rule": "Name the city.",
  "format": "text",
  "clues": [
    { "prompt": "The easiest question", "answer": "Its answer", "hostNote": "Only the host sees this" }
  ],
  "spares": [
    { "prompt": "A backup question", "answer": "Its answer" }
  ]
}
```

- The first question in `clues` goes in the first row, the second in the next row, and so on. Any left over become backups.
- `spares` is optional. During the game, **Swap in the spare** replaces a question that went wrong.
- `format` decides how a question looks:

  | Format | Extra fields for each question |
  | --- | --- |
  | `text`, `review` | None |
  | `sort` | `items`, each with a `name` and a `group` of `pokemon` or `pharmacy`. The TV shows the names, and on the answer stamps each one and picks out the only one in its group: the odd one out |
  | `script` | `script`, the lines the host reads out |
  | `pair`, `trio` | `parts`: two pieces of text for `pair`, three or four for `trio` |
  | `letters` | `letters`, the letters the answer must contain. Separate groups with a space, such as `CC OO` |
  | `word` | `meaning` and `hint`, both optional |
  | `punchline` | `punchline`, shown after the answer |

- A category can also have `timerSeconds`, `highlight` (letters to light up in each answer), `hostRule` (a rule only the host sees) and, with punchlines, `secretTitle` and `punchlineBonus`.
- `transition` is optional. It is how the category's questions arrive on the TV: `rocket`, `capsule`, `gossip`, `tear`, `metro`, `crash`, `doubles`, `book`, `digits`, `star`, `feed`, `doors` or `rum`. Without it, the format or the title decides, so a new category always gets one. The next thing the host does skips to the question. Browsers that are set to reduce motion show the question straight away.

### Change the rounds

Reorder, add or remove entries in `rounds`. Each has a `name` and a `type`:

- `board` needs `points` and `categories`.
- `stakes` can have `knockOut` and `question`, the `id` of the question planned for it. The host can still pick another.
- `rapid` uses `rapid-fire.json`. With `"fromZero": true`, the teams still playing start it on 0. The team that was lower before it still goes first.

### Write the Rapid Fire survey

Every team gets the same questions. A question can have as many survey answers as you like, each with the points it is worth, which is usually how many people in the survey gave it:

```json
{
  "title": "Rapid Fire",
  "rule": "Name what the survey said.",
  "secondsPerTeam": 60,
  "questions": [
    {
      "prompt": "Name something people do at a traffic signal",
      "hostNote": "Only the host sees this",
      "answers": [
        { "answer": "Check phone", "points": 38 },
        { "answer": "Honk", "points": 27 },
        { "answer": "Sell flowers", "points": 12 }
      ]
    }
  ]
}
```

`rule` and `hostNote` are optional, and so is `hostRule`, a rule only the host sees. Points are whole numbers above 0. The survey answers never go on the TV, only what the teams said.

The winner comes after the last round, whatever kind it is.

If a file has a mistake, the host screen says which file and which question. A game in progress carries on with the last good version.

## Before the party

Try it once in the real room, with the real TV, Wi-Fi and phones. Check that:

- every phone can join and buzz
- the phones' screens stay on while the page is open
- the sound is loud enough
- the board can be read from the sofa

To clear a test game, open **More** on the host screen and choose **Start a new game**.

## Run the tests

```powershell
npm test
```

The tests use their own made-up questions, so they run without your `content` folder.

## Credits

The fonts are Anek Kannada, Baloo Tamma 2 and Jersey, under the SIL Open Font License. [NoSleep.js](https://github.com/richtr/NoSleep.js) (MIT) keeps the phones awake. The drawings and sounds were made for this project.
