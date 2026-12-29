# Macha Money

A live party quiz for 3 or 4 teams, run from one Windows laptop. The TV shows the game, the host screen shows the answers and controls, and each player's phone is a buzzer. Nothing needs the internet once it is installed.

## Start the game

1. Install [Node.js](https://nodejs.org) 22 or newer, then run `npm install` in this folder. You do this once per laptop, with internet.
2. Put your questions in `content/questions.json`. That file is not in this repository, because it holds all the answers.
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

## If the phones fail

You can play the whole game without phones. Teams shout or raise a hand, and you press their number on the host screen.

| Key | What it does |
| --- | --- |
| `1` to `4` | That team buzzed first |
| `R` / `W` | Right / Wrong |
| `P` | Pass, in Rapid Fire |
| `Space` | The big yellow button |
| `U` | Undo |
| `M` | Sound on or off |
| `A` to `D` | Open an envelope in Rapid Fire |

In the Stakes Round, teams write their stake and answer on paper, and you type them on the host screen. If you want phone buzzers from somewhere else, open a [BuzzIn.live](https://buzzin.live) room and keep using the number keys here.

## How a game runs

The order comes from `roundOrder` in the questions file.

- **Boards:** the first team to buzz answers. Right adds the points. Wrong takes them away, locks that team out of the clue and opens it for a steal.
- **Rapid Fire:** the team with the lowest score picks an envelope first. Each team gets one timed run. Passes and wrong answers cost nothing.
- **Stakes Round:** every team sees the category, stakes points in secret, then answers the same question. Right wins the stake and wrong loses it.

Every host action can be undone, one step at a time. To correct a score, click the team's score on the host screen.

## Change the questions

Edit `content/questions.json` and save. The game picks up the change straight away, and no code needs to change.

- **Show name:** change `title` at the top.
- **Clues:** copy one that exists in the same category and change its text. `spares` holds a category's backup clues.
- **Categories and boards:** add or remove them freely. The board resizes itself.
- **Rounds:** change `roundOrder` to reorder or drop rounds. The Stakes Round has to stay last.

If the file has a mistake, the host screen says what is wrong and where. A game in progress carries on with the last good version.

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

The tests use their own made-up questions, so they run without your file.

## Credits

The fonts are Anek Kannada, Baloo Tamma 2 and Jersey, under the SIL Open Font License. [NoSleep.js](https://github.com/richtr/NoSleep.js) (MIT) keeps the phones awake. The drawings and sounds were made for this project.
