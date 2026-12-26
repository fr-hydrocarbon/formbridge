# Demo video, 2:30 to 2:50

A script films the app: [`scripts/film-demo.ts`](../scripts/film-demo.ts) uses it like a person would. Waiting is cut out, and the film says so. Then the scenes are put together: the camera goes close to what is spoken about, so that it can be read on a phone too. A person only has to speak over it.

The app, the AI's answers and the finished PDF are real. Only the camera moves, the pointer, the captions and the four pictures without the app are drawn afterwards. The person, María López Rivera, is made up.

## 1. Film it

```bash
npm run build
npm run film                       # rehearsal: a script plays the AI, and the film shows the Test mode label
npm run film -- --real             # the film to publish. Uses about 60 free requests
npm run film -- --real scam        # films only this scene again, and puts the film together anew
npm run film -- --real --edit      # films nothing, and only puts the film together anew
```

Two scenes show the app. `clinic` uses a new photo, so the AI really reads it in every take. `scam` opens a sample whose reading is stored. The app is recorded twice as large as the film ([`film.ts`](../scripts/lib/film.ts)), so it stays sharp when the camera goes closer. The other four pictures are drawn ([`cards.ts`](../scripts/lib/cards.ts)): the paper, the two finished sheets, the numbers and the end.

You need Google Chrome and ffmpeg. [HyperFrames](https://github.com/heygen-com/hyperframes) puts the scenes together ([`edit.ts`](../scripts/lib/edit.ts)). It is free, `npx` fetches it the first time, and it works on your own computer. The script switches its usage statistics off. All of this takes as long as the film, plus the waiting for the AI, plus about 15 minutes to put it together. In `.cache/film/real` you then have:

| File | For |
| --- | --- |
| `formbridge-demo.mp4` | The film with captions, 1920 × 1080, without sound |
| `formbridge-demo-to-speak.txt` | What to say, with the time of each sentence |
| `formbridge-demo.srt` | The captions once more, to upload to YouTube |

Film on a day with enough free requests left. They come back at midnight in California. The script makes the photo itself: the printed clinic form on a table, seen at an angle. It is not one of the samples, so both readers really read it, in every take.

**Look at it before publishing.** The AI answers a little differently each time.

**The disagreement is real, and it is picked.** On the photo, somebody has already written the member number and corrected one digit by writing over it. In three trial readings, the two readers disagreed about it once. The script never fakes that. If they agree in a take, it throws the take away and films it again, up to six times. So the film shows what happens when they disagree, not how often.

**The film of 26 December.** They disagreed in the first take, and neither of them was right: one left the corrected digit out, the other one read the digit below it. In the second take they agreed. In the third, María López Rivera was only "López" on the form, so there is a rule against that now. The film is the first take, with one second cut out by hand. There the agent ended with "sign the necessary parts on the screen". The app does not leave that sentence to the agent any more.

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
| the paper | The clinic form on a table, closer and closer to *I agree to pay…* | The problem, with one number from KFF |
| clinic | Spanish is chosen, a photo is added, the promise that it holds nothing private | How it starts |
| | Two readers at work, one after the other | Two models, and the second does not see the first one's answers |
| | The review screen: a digit that was written over, and two readings, with a mark where they differ | What happens when the AI is wrong, and who decides |
| | One sentence, two answers on the paper. Then 3/4/1988, which can be two dates | The interview, and a rule that the code enforces |
| | An explanation in two languages | Help for a helper who does not speak Spanish |
| | "asma y presión alta" becomes two ticks on an English form | Every answer keeps the person's own words as proof |
| | The pink list, and the reason beside *I agree to pay…* | What only a person may do, and what a box can cost |
| the result | The finished PDF and the sheet in Spanish | Her own form, and what is left to do |
| scam | The scam form: the warning, a password, orders to the AI | What the app warns of and refuses |
| the numbers | Results from `docs/eval.json` | Numbers that are not rounded up |
| the end | How many people it could help, the live demo and the repository | Whom it is for, and where to find it |

## Four screenshots

`npm run e2e -- --real` makes them from a real run and puts them in `docs/screenshots`:

1. Review screen with a disagreement, about the digit that was written over. If the readers agree in that run, there is no such picture
2. Interview in Spanish with the answers on the paper
3. Finish screen with the pink and yellow sheets
4. The interview on a phone
