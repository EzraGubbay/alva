---
title: Everything
tags: [sample, alva]
---
# Everything in one file

A paragraph with **bold**, *italic*, ~~strikethrough~~, ==highlight==, `inline code`, a [web link](https://example.com), a [[Wiki Link]] and a [[Wiki Link|labelled wiki link]].
A single newline is a visible line break.

## Math

Inline $e^{i\pi} + 1 = 0$ and \(a^2 + b^2 = c^2\). Display on one line: $$\int_0^1 x^2\,dx = \tfrac{1}{3}$$ and after it the sentence goes on.

$$
\begin{align}
\nabla \cdot \mathbf{E} &= \frac{\rho}{\varepsilon_0} \\
\nabla \times \mathbf{B} &= \mu_0 \mathbf{J}
\end{align}
$$

\[
\hat\theta = \argmin_\theta \KL(p \,\|\, q_\theta), \qquad \cancel{x} + \argmax_y f(y)
\]

### Math in other places: $x_i$

- A list item with $\sum_{i=1}^n i$
- [ ] An open task with $\alpha$
- [x] A finished task

1. First
2. Second

| Symbol | Meaning |
|---|---|
| $\lambda$ | rate |
| ==$\mu$== | highlighted mean |

> A quote with $\beta$ in it.

**Theorem:** Every bounded sequence has a convergent subsequence.

**Definition:** A set is *compact* if every open cover has a finite subcover.

**Claim:** This is a claim. **Question:** Is it true?

> [!theorem] Bolzano–Weierstrass
> Every bounded sequence in $\mathbb{R}^n$ has a convergent subsequence.

> [!definition] Compact
> Closed and bounded.

> [!warning] Careful
> A warning.

> [!tip] Tip
> A tip.

> [!note] Note
> A note.

> [!proof]- Proof
> Collapsed by default.

---

## Code

```python
def fib(n: int) -> int:
    """Return the n-th Fibonacci number."""
    return n if n < 2 else fib(n - 1) + fib(n - 2)  # slow
```

```algorithm
Input: a list $A$ of $n$ numbers
for i = 1 to n do
    if A[i] > max then
        max = A[i]
    end if
end for
return max
```

```mermaid
graph TD
    A[Open file] --> B{Rendered?}
    B -->|yes| C[Read]
    B -->|no| D[Wait]
```

## Embedded HTML

Press <kbd>⌘</kbd><kbd>S</kbd> to save. <span style="color:red" onclick="alert(1)">Styled span</span>.

<details>
<summary>More</summary>

Hidden **content**.

</details>

![A remote image](https://example.com/image.png)

#### Heading four

##### Heading five
