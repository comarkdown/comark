## Input

```md
- | Name | Value |
  | ---- | ----- |
  | foo  | bar   |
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
                "Name"
              ],
              [
                "th",
                {},
                "Value"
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
                "foo"
              ],
              [
                "td",
                {},
                "bar"
              ]
            ]
          ]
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
    <table>
      <thead>
        <tr>
          <th>Name</th>
          <th>Value</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>foo</td>
          <td>bar</td>
        </tr>
      </tbody>
    </table>
  </li>
  <li>next</li>
</ul>
```

## Markdown

```md
- | Name | Value |
  | ---- | ----- |
  | foo  | bar   |
- next
```
