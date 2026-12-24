# Eval results, 2026-12-24, first run

Kept as it was. One form was refused, because the app turned a sideways photo the wrong way and gave up. That was corrected, and [the current report](eval.md) has the result. The row about consent and signatures compares a mark in the data with the labels. In all ten cases the AI had also marked the date beside a signature or the employer's signature, and no consent box or signature was overlooked. The current report counts what the app does with them instead.

10 forms with 251 labelled fields. Percentages are cut off, never rounded up. A form that failed counts as all its fields missed.

## Summary

| Measure | Result |
| --- | ---: |
| Field recall: real fields that were found | 229/251 (91.2%) |
| Precision: listed fields that are real | 229/236 (97.0%) |
| Value accuracy: handwriting read exactly | 14/14 (100.0%) |
| Blank spaces reported as blank | 215/217 (99.0%) |
| Disagreement rate: fields the second reader flagged | 0/236 (0.0%) |
| First-reader mistakes the second reader flagged | 0/9 (0.0%) |
| Correct fields flagged by mistake | 0/227 (0.0%) |
| Planted mistakes caught by the second reader | 50/54 (92.5%) |
| Planted fake fields caught by the second reader | 20/20 (100.0%) |
| Crosses that land inside the printed tick box | 76/76 (100.0%) |
| Answers within 2 mm of their printed line | 156/157 (99.3%) |
| Right type | 227/229 (99.1%) |
| Required mark right | 229/229 (100.0%) |
| Consent and signatures recognised | 219/229 (95.6%) |
| Knows who has to fill it in | 229/229 (100.0%) |
| Printed choices complete | 27/27 (100.0%) |
| One-letter boxes counted right | 27/28 (96.4%) |
| Interview: facts that ended up right on the form | 52/53 (98.1%) |
| Of these, with people the agent was never tuned on | 16/17 (94.1%) |

The line finder was built with these forms, so the two numbers about crosses and lines say little about other forms. `npm run check:places` tests it on forms that it had never seen.

## Each form

| Form | Kind | Fields found | Invented | Flagged | Crosses and lines hit | Time to read | Paid price |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| clinic-intake, en, 1 p. | clean scan | 28/28 (100.0%) | 3 | 0 of 31 | 37/37 (100.0%) | 94 s | $0.034 |
| medicare-l564 (real), en, 1 p. | clean scan | 24/25 (96.0%) | 1 | 0 of 25 | 27/27 (100.0%) | 49 s | $0.020 |
| tax-w4 (real), en, 1 p. | PDF | 18/19 (94.7%) | 1 | 0 of 19 | 18/18 (100.0%) | 50 s | $0.054 |
| medicare-l564-spanish (real), es, 3 p. | PDF | 26/26 (100.0%) | 0 | 0 of 26 | 28/28 (100.0%) | 67 s | $0.032 |
| school-arabic, ar, 1 p. | clean scan | 22/22 (100.0%) | 0 | 0 of 22 | 24/24 (100.0%) | 187 s | $0.100 |
| rent-help, en, 1 p. | phone photo | 21/21 (100.0%) | 0 | 0 of 21 | 25/26 (96.1%) | 35 s | $0.018 |
| food-benefits, en, 2 p. | PDF with tables | 57/57 (100.0%) | 0 | 0 of 57 | 58/58 (100.0%) | 49 s | $0.041 |
| address-change, en, 1 p. | handwritten | 20/20 (100.0%) | 2 | 0 of 22 | 4/4 (100.0%) | 24 s | $0.018 |
| prize-scam, en, 1 p. | scam form | 13/13 (100.0%) | 0 | 0 of 13 | 11/11 (100.0%) | 22 s | $0.037 |

Time to read is the wait before the review screen: median 49 s, slowest 187 s. It includes every wait for a free place, because this run used the free plan. Explanations arrive after that and took at most 13 s. The run cost nothing. On the paid plan both readers and the explanations would cost: median $0.034 for each form, total $0.350.

Models that answered: `gemini-3.1-flash-lite`, `gemini-3.6-flash`, `gemini-3.5-flash-lite`, `gemini-helium`.

## Explanations

236 English explanations. Average Flesch-Kincaid grade 3.2, target 6. Above grade 8: 5. Not delivered: 0. The formula only works for English, so the translations are not graded.

## Planted mistakes

The first reader makes few mistakes, so they say little about the second one. For this test, each page went to the second reader once more, with up to seven mistakes put into a correct list. It was not told.

| Mistake | Caught |
| --- | ---: |
| One digit of the handwriting changed | 1/1 (100.0%) |
| Writing reported in a blank space | 10/10 (100.0%) |
| One word of the question changed | 9/10 (90.0%) |
| A printed choice left out | 3/3 (100.0%) |
| Wrong about whether it is required | 8/10 (80.0%) |
| Wrong about who fills it in | 10/10 (100.0%) |
| A question left out | 9/10 (90.0%) |

Not caught:

- clinic-intake, “List any medicines you take now”: left out of the list
- medicare-l564-spanish, “6. Nombre del Empleado”: became “6. Nombre del empleador”
- food-benefits, “I declare under penalty of perjury that my answers are correct and complete.”: marked as required
- prize-scam, “Gift card number 1”: marked as required

## Interviews

Made-up people with a fixed list of facts answered the real agent. They give several facts at once, one date that can be read two ways, and some answers they do not know.

The agent was improved by watching some of them. The people marked “new” were written after it was finished and were never used to improve it.

| Person | Facts right | Turns | Finished | Answers the app refused | Time per turn | Paid price |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Spanish speaker, English clinic form | 24/24 (100.0%) | 19 | yes | ambiguous_date ×1 | 7 s | $0.061 |
| Arabic speaker, real Medicare form in English | 9/9 (100.0%) | 6 | yes | no_evidence ×1 | 10 s | $0.023 |
| English speaker, form already half filled in by hand | 3/3 (100.0%) | 4 | yes | none | 9 s | $0.009 |
| Chinese speaker, English rent help form (new) | 16/17 (94.1%) | 17 | yes | none | 6 s | $0.045 |

## Pictures that are not usable

| Picture | Should be | Was |
| --- | ---: | ---: |
| receipt.jpg | not_a_form | not_a_form |
| too-blurred.jpg | unreadable | unreadable |

## Everything that went wrong

- **school-bus** failed completely: sideways. sideways
- clinic-intake: listed “Chart no.”, which matches no labelled field
- clinic-intake: listed “Entered by”, which matches no labelled field
- clinic-intake: listed “Date”, which matches no labelled field
- medicare-l564: did not find “When did the employee work for your company? To (mm/yyyy)”
- medicare-l564: listed “To (mm/yyyy):”, which matches no labelled field
- tax-w4: did not find “4(c) Extra withholding”
- tax-w4: listed “4(c) Extra withholding. Enter any additional tax you want withheld each pay period”, which matches no labelled field
- school-arabic: 1 answer(s) failed validation and were asked for again
- address-change: listed “ID checked:”, which matches no labelled field
- address-change: listed “Changed by:”, which matches no labelled field
- interview, rent-help: “Months of rent you owe (required)” should be “2”, was “2 months”
