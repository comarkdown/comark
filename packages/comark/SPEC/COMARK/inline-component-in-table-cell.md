## Input

```md
| :badge[x] | b |
| - | - |
| 1 | 2 |
```

## AST

```json
{
  "frontmatter": {},
  "meta": {},
  "nodes": [
    [
      "table",
      {},
      [
        "thead",
        {},
        [
          "tr",
          {},
          [
            "th",
            {},
            [
              "badge",
              {},
              "x"
            ]
          ],
          [
            "th",
            {},
            "b"
          ]
        ]
      ],
      [
        "tbody",
        {},
        [
          "tr",
          {},
          [
            "td",
            {},
            "1"
          ],
          [
            "td",
            {},
            "2"
          ]
        ]
      ]
    ]
  ]
}
```

## HTML

```html
<table>
  <thead>
    <tr>
      <th>
        <badge>
          x
        </badge>
      </th>
      <th>b</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>1</td>
      <td>2</td>
    </tr>
  </tbody>
</table>
```

## Markdown

```md
| :badge[x] | b   |
| --------- | --- |
| 1         | 2   |
```

## Markdown HTML

```md
| <badge>  x  </badge> | b   |
| -------------------- | --- |
| 1                    | 2   |
```
