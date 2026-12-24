---
name: design
description: >-
  Write down what must always hold before writing code: the states, the operations, their conditions and failures, and the laws
  that tests can check. Use for new domain logic, a protocol between two parts, money, stock, permissions or anything whose
  failure is expensive, or when the user asks for contracts or laws. Skip for screens without logic, scripts and small fixes.
---

# Design by laws

Work in this order. Each step is a few lines in the feature's specification, in the project's own words.

1. **States.** What values exist, and which of them make no sense? Choose types in which the senseless ones cannot be written. Where the language cannot do that, one function checks the value at the edge of the system, and the inside trusts it.
2. **Operations.** For each: what goes in, what comes out, and every way it can fail. A failure the caller can act on is part of the result, not a surprise.
3. **Conditions.** What must be true before, and what is true after. Say what happens when the condition does not hold.
4. **Laws.** What stays true through any order of operations. Ask these questions; most designs answer yes to two or three:

   | Question | Law |
   |---|---|
   | Is something counted? | What goes in is what is there and what went out |
   | Can the same request arrive twice? | The second changes nothing |
   | Can two things happen at once? | Every order gives an allowed result |
   | Is it written and read again? | What is read is what was written |
   | Can it be undone? | Undoing gives the state from before |
   | Are parts put together? | Grouping them otherwise gives the same whole |
   | Is there a fast way and a simple way? | Both give the same answer |

5. **Effects.** Which parts touch the clock, the network, the disk or chance? Keep them at the edge, and the rules in functions that only compute.
6. **Failures between steps.** What if the program stops after each step? Say what the next start finds.

## From a law to a test

A law is tested with many made-up inputs, not with one example. Use the project's own library for that if it has one; otherwise a loop over a fixed list of seeds is enough. Then break the code on purpose, once for each law: a law whose test still passes guards nothing.

## Where this goes wrong

- A law that repeats the code proves nothing. Write it without looking at the code.
- "It works correctly" is not a law. If no input could show it to be false, leave it out.
- A name from mathematics helps only if its laws are used. Do not build a structure for one use.
- Three laws that matter are better than twelve that nobody reads.

In a specification for `af`, a law is one line, `- L1: ...`, and each case one line, `- S1: given ..., when ..., then ...`.
