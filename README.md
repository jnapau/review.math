# review.math

A personal, frictionless math reviewer: a daily spaced-repetition routine with game modes, built for BS Math courses.

**No build step.** Plain HTML/CSS/JS + KaTeX + math.js (from CDN). Deploy the repo root as a static site on Vercel (Framework preset: *Other*, no build command, output directory `.`).

## Modes
| Mode | Item type | What it does |
|---|---|---|
| Flashcards | `def`, `q` | Flip, then rate (or swipe left/right). Sometimes reversed: definition → name the term. |
| Theorem Fluency | `thm` | Assumptions, implication direction, contrapositives, equivalent rephrasings, and consequences. |
| Verdict | `tf` | True/False, then pick the correct justification. Right verdict + wrong reason = partial credit. |
| Proof Builder | `proof` | Tap proof lines into order; trap lines don't belong. Or write it yourself and compare. |
| Negation | `neg` | Negate quantified statements. |
| Sort | `sort` | Swipe examples vs non-examples. |
| Exam Simulation | review items | Timed, no retries. |

## The routine
- Every item has its own spaced-repetition schedule. Missed items come back **in the same session** and again within 10 minutes / next day.
- Max gap between reviews is capped (default 14 days) so nothing disappears.
- **Exam phases:** each topic belongs to an exam. The current exam's topics come up at full frequency. Once an exam's date passes (or you tick *Done*), its topics fade by half every *N* days (default 10) down to a floor (12%). If the final is cumulative, old topics ramp back up during the last 14 days before it.

## Saving & Cloud Sync
Everything auto-saves to the browser (`localStorage`). For cross-device sync (laptop ⇄ phone):

1. Create a Supabase project and open **SQL Editor**.
2. Run [`supabase/schema.sql`](supabase/schema.sql) to create the `app_data` table and private `review-assets` bucket used for topic photos. Row-level security is enabled; the app accesses them only through its server-side API.
3. Set `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `AUTH_USER`, `AUTH_PASS`, and `AUTH_SECRET` in the Vercel project's Environment Variables, then redeploy. Keep the service role key server-side; never put it in browser code or a `VITE_`/`NEXT_PUBLIC_` variable.
4. On the device that has your existing courses and items, open **Settings → Download backup** first, then **Sync now**. Sign in on the other device and use **Reload from cloud** if it has stale local data.

The app stores a device-local copy and synchronizes a cloud copy per configured username. Older content already in `localStorage` stays on that device until it is pushed to the cloud. Do not choose **Reload from cloud** on the only device with your content before the first successful upload. You can download or restore JSON backups anytime. Topic reference photos upload to the private `review-assets` bucket and their metadata syncs with the rest of your data.

## Content format
Paste in **Add**. Use `$...$` for math. A new item starts with its keyword; lines without a keyword continue the previous line. `% comment`, `## Topic` assigns following items to a topic.

```
def: Subspace :: A subset $W\subseteq V$ closed under addition and scalar multiplication, containing $0$.

thm: Rank–Nullity Theorem
if: $T: V\to W$ is linear
if: $V$ is finite-dimensional
then: $\dim V = \rank T + \nullity T$
rephrase: The dimension of the domain is the sum of the dimensions of the kernel and image.
follows: If $T$ is injective, then $\ker T=\{0\}$.
not: If $\dim V=\dim W$, then every linear map $T:V\to W$ is injective.
trap: $W$ is finite-dimensional

tf: Every square matrix is diagonalizable.
ans: false
why: $\begin{pmatrix}0&1\\0&0\end{pmatrix}$ is not diagonalizable.
wrong: Every matrix has $n$ eigenvalues counted with multiplicity.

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

Add handwritten solutions and formula sheets as images inside each topic. They are saved for reference and do not enter the review routine.

Older `solve:` items remain visible as reference-only entries, but are excluded from practice and daily review.

**AI shortcut:** *Add → Copy AI prompt*, paste into ChatGPT/Gemini followed by your notes, paste the result back.

## Keyboard
`Space`/`Enter` flip & continue · `1–4` rate / pick option · `T`/`F` verdict · `←`/`→` sort · `Esc` end session · `Ctrl+Enter` save in editor.
