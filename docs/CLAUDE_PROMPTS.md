# Prompt templates for Claude (copy, fill the brackets, paste)

These follow Anthropic's prompting advice: material first and question last, examples over rules,
permission to say "I don't know", and broad-then-narrow.

## 1. Start a big job (checklist only)
> Read CLAUDE.md and claude-tasks.json. Do not write code yet. Plan [GOAL] and add it to
> claude-tasks.json as small items, each with its own "test". Show me the new items.

## 2. Next step (one item per round)
> Do the next item in claude-tasks.json with done=false. Only that item. Run its test.
> Set done=true only if the test passes. Be ambitious: build the complete version, not the minimum.

## 3. Question about long material (documents first, question last)
> [paste files, logs, contract code or chat export here]
>
> First quote the parts of the material above that matter. Then answer: [QUESTION].
> If the material does not answer it, say "I don't know" and tell me what is missing.

## 4. Get it right with examples, not more rules
> Write [THING]. Match these examples:
> Good: [example 1]
> Good: [example 2]
> Good: [example 3]
> Bad: [example of what you don't want]

## 5. Choose between options (broad, then narrow)
> List every reasonable option for [DECISION] with one line each. Then pick the best 3 and compare
> them on [cost / safety / speed / user experience]. Recommend one and say what would change your mind.

## 6. Big data file (don't paste it)
> The file is at [PATH]. Don't read it all. Write a script that reads it and prints only [WHAT I NEED].
