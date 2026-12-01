## Input

```md
- Item with quote:

  > Quote level 1

  - Nested item with quote:

    > Quote level 2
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
          "p",
          {},
          "Item with quote:"
        ],
        [
          "blockquote",
          {},
          [
            "p",
            {},
            "Quote level 1"
          ]
        ],
        [
          "ul",
          {},
          [
            "li",
            {},
            [
              "p",
              {},
              "Nested item with quote:"
            ],
            [
              "blockquote",
              {},
              [
                "p",
                {},
                "Quote level 2"
              ]
            ]
          ]
        ]
      ]
    ]
  ]
}
```

## HTML

```html
<ul>
  <li>
    <p>Item with quote:</p>
    <blockquote>
      <p>Quote level 1</p>
    </blockquote>
    <ul>
      <li>
        <p>Nested item with quote:</p>
        <blockquote>
          <p>Quote level 2</p>
        </blockquote>
      </li>
    </ul>
  </li>
</ul>
```

## Markdown

```md
- Item with quote:
  > Quote level 1

  - Nested item with quote:
    > Quote level 2
```
