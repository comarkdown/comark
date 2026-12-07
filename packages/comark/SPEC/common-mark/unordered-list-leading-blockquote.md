## Input

```md
- > a
  > b
- next
```

## AST

```json
{
  "frontmatter": {},
  "meta": {},
  "nodes": [
    [
      "ul",
      {},
      [
        "li",
        {},
        [
          "blockquote",
          {},
          "a\nb"
        ]
      ],
      [
        "li",
        {},
        "next"
      ]
    ]
  ]
}
```

## HTML

```html
<ul>
  <li>
    <blockquote>
      a
      b
    </blockquote>
  </li>
  <li>next</li>
</ul>
```

## Markdown

```md
- > a
  > b
- next
```
