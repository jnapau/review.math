# review.math

A personal, frictionless math reviewer: a daily spaced-repetition routine with game modes, built for BS Math courses.

**No build step.** Plain HTML/CSS/JS + KaTeX + math.js (from CDN). Deploy the repo root as a static site on Vercel (Framework preset: *Other*, no build command, output directory `.`).

## Modes
| Mode | Item type | What it does |
|---|---|---|
| Flashcards | `def`, `q` | Flip, then rate (or swipe left/right). Sometimes reversed: definition → name the term. |
| Theorem Quest | `thm` | *What follows?* · *Select ALL needed hypotheses* · *Missing hypothesis* · *Name this result*. 3 hearts in practice mode. |
| Verdict | `tf` | True/False, then pick the correct justification. Right verdict + wrong reason = partial credit. |
| Workbench | `solve` | Typed answers auto-checked for equivalence (numbers, expressions, matrices `[1,2;3,4]`, sets `{1,2}`). Hint ladder, or "solved on paper". |
| Proof Builder | `proof` | Tap proof lines into order; trap lines don't belong. Or write it yourself and compare. |
| Negation | `neg` | Negate quantified statements. |
| Sort | `sort` | Swipe examples vs non-examples. |
| Exam Simulation | all | Timed, no retries. |

## The routine
- Every item has its own spaced-repetition schedule. Missed items come back **in the same session** and again within 10 minutes / next day.
- Max gap between reviews is capped (default 14 days) so nothing disappears.
- **Exam phases:** each topic belongs to an exam. The current exam's topics come up at full frequency. Once an exam's date passes (or you tick *Done*), its topics fade by half every *N* days (default 10) down to a floor (12%). If the final is cumulative, old topics ramp back up during the last 14 days before it.

## Saving & Cloud Sync
Everything auto-saves to the browser (localStorage). For cross-device sync (laptop ⇄ phone), set up a free **Supabase** project (`app_data` table with RLS enabled) and configure `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `AUTH_USER`, `AUTH_PASS`, and `AUTH_SECRET` in Vercel Environment Variables. You can also download/restore JSON backups anytime.

## Content format
Paste in **Add**. Use `$...$` for math. A new item starts with its keyword; lines without a keyword continue the previous line. `% comment`, `## Topic` assigns following items to a topic.

```
def: Subspace :: A subset $W\subseteq V$ closed under addition and scalar multiplication, containing $0$.

thm: Rank–Nullity Theorem
if: $T: V\to W$ is linear
if: $V$ is finite-dimensional
then: $\dim V = \rank T + \nullity T$
trap: $W$ is finite-dimensional

tf: Every square matrix is diagonalizable.
ans: false
why: $\begin{pmatrix}0&1\\0&0\end{pmatrix}$ is not diagonalizable.
wrong: Every matrix has $n$ eigenvalues counted with multiplicity.

solve: Compute $A^{-1}$ for $A=\begin{pmatrix}2&0\\0&4\end{pmatrix}$.
ans: [1/2, 0; 0, 1/4]
hint: Diagonal matrices invert entrywise.
step: $A^{-1}=\operatorname{diag}(1/2, 1/4)$

proof: If $AB=I$ for square $A,B$ then $BA=I$.
step: $\det A\det B = 1$, so $A$ is invertible.
step: $B = A^{-1}AB = A^{-1}$.
step: Hence $BA = A^{-1}A = I$.
trap: Matrix multiplication is commutative, so $BA=AB=I$.

neg: $\forall \varepsilon>0\ \exists N\ \forall n\ge N: |a_n-L|<\varepsilon$
ans: $\exists \varepsilon>0\ \forall N\ \exists n\ge N: |a_n-L|\ge\varepsilon$

sort: Is it a subspace of $\R^2$?
labels: Subspace | Not a subspace
yes: $\{(x,0)\}$
no: $\{(x,1)\}$
```

Built-in macros: `\R \N \Z \Q \C \F \eps \rank \nullity \tr \Span \im \GL \SL \Aut \adj \Col \Row \Nul \diag` (add more in Settings).

**AI shortcut:** *Add → Copy AI prompt*, paste into ChatGPT/Gemini followed by your notes, paste the result back.

## Keyboard
`Space`/`Enter` flip & continue · `1–4` rate / pick option · `T`/`F` verdict · `←`/`→` sort · `Esc` end session · `Ctrl+Enter` save in editor.
