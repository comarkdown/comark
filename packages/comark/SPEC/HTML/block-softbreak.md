## Input

```md
<p align="center">
  <b>Fast</b>
  and small, for
  <i>every</i>
  <u>project</u>
</p>
```

## AST

```json
{
  "frontmatter": {},
  "meta": {},
  "nodes": [
    [
      "p",
      {
        "$": {
          "html": 1,
          "block": 1
        },
        "align": "center"
      },
      [
        "b",
        {
          "$": {
            "html": 1,
            "block": 0
          }
        },
        "Fast"
      ],
      "\nand small, for\n",
      [
        "i",
        {
          "$": {
            "html": 1,
            "block": 0
          }
        },
        "every"
      ],
      "\n",
      [
        "u",
        {
          "$": {
            "html": 1,
            "block": 0
          }
        },
        "project"
      ]
    ]
  ]
}
```

## HTML

```html
<p align="center">
  <b>Fast</b>
  and small, for
  <i>every</i>
  <u>project</u>
</p>
```

## Markdown

```md
<p align="center">
<b>Fast</b>
and small, for
<i>every</i>
<u>project</u>
</p>
```
