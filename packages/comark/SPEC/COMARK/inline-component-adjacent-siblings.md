## Input

```md
[a]{.x}[b]{.y}

**bold**:badge[x]

:badge[a]:badge[b]
```

## AST

```json
{
  "frontmatter": {},
  "meta": {},
  "nodes": [
    [
      "p",
      {},
      [
        "span",
        {
          "class": "x"
        },
        "a"
      ],
      [
        "span",
        {
          "class": "y"
        },
        "b"
      ]
    ],
    [
      "p",
      {},
      [
        "strong",
        {},
        "bold"
      ],
      [
        "badge",
        {},
        "x"
      ]
    ],
    [
      "p",
      {},
      [
        "badge",
        {},
        "a"
      ],
      [
        "badge",
        {},
        "b"
      ]
    ]
  ]
}
```

## HTML

```html
<p><span class="x">a</span><span class="y">b</span></p>
<p>
  <strong>bold</strong>
  <badge>x</badge>
</p>
<p>
  <badge>a</badge>
  <badge>b</badge>
</p>
```

## Markdown

```md
[a]{.x}[b]{.y}

**bold**:badge[x]

:badge[a]:badge[b]
```

## Markdown HTML

```md
<span class="x">a</span><span class="y">b</span>

**bold**<badge>x</badge>

<badge>a</badge><badge>b</badge>
```
