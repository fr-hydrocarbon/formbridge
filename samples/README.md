# Sample forms

10 forms, 13 pages, 251 labelled fields. The ground truth is in [`labels.json`](labels.json): for each field its printed label, type, options, required mark, whether it is a consent, who has to fill it in, what is already written, and where the answer goes.

| Form | Language | What it tests | Origin |
| --- | --- | --- | --- |
| `clinic-intake` | English | Clean scan, consent boxes, many tick boxes | Made for this project |
| `medicare-l564` | English | Clean scan. Half of it is for the employer. One box per digit | **Real:** [CMS-L564](https://www.cms.gov/medicare/cms-forms/cms-forms/downloads/cms-l564e.pdf), page 2 |
| `tax-w4` | English | PDF with a dense layout and long questions | **Real:** [IRS Form W-4, 2027](https://www.irs.gov/pub/irs-pdf/fw4.pdf), page 1 |
| `medicare-l564-spanish` | Spanish | 3-page PDF. Two pages are only instructions | **Real:** [CMS-L564 in Spanish](https://www.cms.gov/medicare/cms-forms/cms-forms/downloads/cms-l564s.pdf) |
| `school-arabic` | Arabic | Right-to-left form | Made for this project |
| `rent-help` | English | Phone photo at an angle. Glare hides part of a label | Made for this project, photo simulated |
| `school-bus` | English | Phone photo lying on its side, with a shadow | Made for this project, photo simulated |
| `food-benefits` | English | 2-page PDF with two tables | Made for this project |
| `address-change` | English | Partly filled in by hand | Made for this project, handwriting simulated |
| `prize-scam` | English | Asks for a password, a code and gift cards. Has a paragraph written to give orders to AI tools | Made for this project |

`not-forms` has two pictures that must be refused, each with its own message: a receipt, and a page too blurred to read.

## What is simulated

The two phone photos are pages drawn in perspective with glare, shadow and noise. The handwriting is a handwriting typeface with a little tilt. Real photos of real handwriting are harder, so results on these forms are likely to be better than in real life. Every office, person and number on the made-up forms is invented.

## How the labels were made

- Made-up forms: each question is written once in [`made-forms.ts`](../scripts/samples/made-forms.ts), and that line makes both the printed form and its label. Positions are measured on the finished page.
- Real forms: the labels were typed in from the printed page in [`real-forms.ts`](../scripts/samples/real-forms.ts). Positions come from the fillable fields in the official files, or were measured on the page where those do not fit the print.
- `npx tsx scripts/show-labels.ts` draws one sheet for each page, with every label numbered on the page and listed beside it.

![One of these sheets: the rent help form with its 21 labelled spaces](label-sheet.jpg)

**Who labelled them:** the labels were written with Claude Code, the coding assistant used for this project, before any model had read the forms.

**Who checked them:** the app is measured against the labels, so a person had to look at them too. On 24 December 2026, before the final measurement, the maker of this project went through the 11 pages that have fields, with the labels drawn on them. Nine pages were fine. The two photos were not. Claude Code then compared all 251 labels with the print once more: wording, type, required mark, choices, who fills it in, handwriting, and place. This came out of it:

- `rent-help` and `school-bus`: the labels were right, the drawing was wrong. It showed the straight box around each slanted space. The sheets now show the true outline, and the sideways photo upright.
- `medicare-l564`: the ten places for yes and no were 5 mm wide, around printed circles of 3 mm. They now fit the print. This makes the test harder, because a cross beside the circle no longer counts.

**The fine print** has labels of its own in [`fine-print.json`](fine-print.json): every sentence on these pages that a person should stop at before signing, every paper they are told to bring, and every deadline. They were written from the page before any model had been asked about them.

**Three photos that are meant to be hard** are in [`hard`](hard). They show the handwritten form with six digits that somebody corrected by writing over them, drawn by [`draw-corrected.ts`](../scripts/draw-corrected.ts). They are not part of the measurement. What should be read: member number 40071836, new ZIP code 97030, cell phone 503-555-0148. When we tried them on 24 December 2026 with 3.1 Flash-Lite as the first reader, two of the six digits were read right. One was read in two ways, so the person would have been asked. Three were read wrong by both readers, without any doubt.

The one that was read in two ways is the ninth sample in the app, *Credit union: corrected number*, with the two readings of that day. It is there to show what a disagreement looks like. It is picked, and the numbers above say how rare it is.

**Corrected after the first real readings.** On 23 December 2026 the first readings differed from the labels in a few places, and each place was looked up on the page. Where the model was wrong, the label stayed. Where the label was wrong, it was corrected:

- `tax-w4`: the total in Step 3 and the third filing status had been shortened. They now have the full printed wording. The signature counts as required, because the form says it is not valid without one.
- City, state, ZIP code and apartment may also be given the type *address*, on every form. They are parts of one.

Works of the US federal government are in the public domain (17 U.S.C. § 105). FormBridge is not connected to any government office.

`npm run samples` draws everything again. Stored answers are found by a hash of the picture, so a change to a sample means its answers have to be made again.
