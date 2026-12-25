# Demo video, 2:30 to 2:50

A script films the app: [`scripts/film-demo.ts`](../scripts/film-demo.ts) uses it like a person would, with a pointer that can be seen. Waiting is cut out, and the film says so. A person only has to speak over it.

Everything on screen is real: the app, the AI's answers and the finished PDF. The person, María López Rivera, is made up.

## 1. Film it

```bash
npm run build
npm run film                       # rehearsal: a script plays the AI, and the film shows the Test mode label
npm run film -- --real             # the film to publish. Uses about 60 free requests
npm run film -- --real numbers     # films only this scene again, and puts the film together anew
```

There are four scenes: `paper`, `clinic`, `scam` and `numbers`. `clinic` uses a new photo, so the AI really reads it in every take. `scam` opens a sample whose reading is stored. You need Google Chrome and ffmpeg. It takes as long as the film, plus the waiting for the AI. In `.cache/film/real` you then have:

| File | For |
| --- | --- |
| `formbridge-demo.mp4` | The film with captions, 1920 × 1080, without sound |
| `formbridge-demo-to-speak.txt` | What to say, with the time of each sentence |
| `formbridge-demo.srt` | The captions once more, to upload to YouTube |

Film on a day with enough free requests left. They come back at midnight in California. The script makes the photo itself: the printed clinic form on a table, seen at an angle. It is not one of the samples, so both readers really read it, in every take.

**Look at it before publishing.** The AI answers a little differently each time.

**The disagreement is real, and it is picked.** On the photo, somebody has already written the member number and corrected one digit by writing over it. In three trial readings, the two readers disagreed about it once. The script never fakes that. If they agree in a take, it throws the take away and films it again, up to six times. So the film shows what happens when they disagree, not how often.

## 2. Speak over it

Play the film and read the sentences from the text file aloud while you record. Any app for voice recordings will do. Speak slowly. The caption changes when the next sentence is due.

It also works the other way round. Record the sentences first, and write how many seconds each one takes into `.cache/voice/seconds.json`, as `{ "the sentence": 4.2 }`. The next film then gives every sentence that time.

## 3. Check the result

- 2:30 to 2:50 long
- Every number is in the README
- The banner *This is not legal, medical, or immigration advice* is visible
- No *Test mode* label. If there is one, this was a rehearsal
- No real names, numbers or documents

## What the film shows

| Scene | On screen | Shows |
| --- | --- | --- |
| paper | The clinic form on a table, closer and closer to *Member ID number* and *I agree to pay…* | The problem, with one number from KFF |
| clinic | Spanish is chosen, a photo is added, the promise that it holds nothing private | How it starts |
| | Two readers at work, one after the other | Two models, and the second does not see the first one's answers |
| | The review screen: a digit that was written over, and two readings, with a mark where they differ | What happens when the AI is wrong, and who decides |
| | One sentence, two answers on the paper. Then 3/4/1988, which can be two dates | The interview, and a rule that the code enforces |
| | An explanation in two languages | Help for a helper who does not speak Spanish |
| | "asma y presión alta" becomes two ticks on an English form | Every answer keeps the person's own words as proof |
| | The pink list, and the reason beside *I agree to pay…* | What only a person may do, and what a box can cost |
| | The finished PDF and the sheet in Spanish | The result |
| scam | The scam form: the warning, a password, orders to the AI | What the app warns of and refuses |
| numbers | Results from `docs/eval.json`, then the address of the repository | Numbers that are not rounded up |

## Four screenshots

`npm run e2e -- --real` makes them from a real run and puts them in `docs/screenshots`:

1. Review screen with a disagreement, about the digit that was written over. If the readers agree in that run, there is no such picture
2. Interview in Spanish with the answers on the paper
3. Finish screen with the pink and yellow sheets
4. The interview on a phone
