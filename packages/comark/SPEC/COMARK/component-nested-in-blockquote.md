## Input

```md
> ::card
> :::note
> First
> :::
>
> :::note{title="Two"}
> ```js
> let a
> ```
> :::
> ::
>
> ::card
> #title
> Title
>
> #body
> :::note
> Second
> :::
> ::
```

## AST

```json
{
  "frontmatter": {},
  "meta": {},
  "nodes": [
    [
      "blockquote",
      {},
      [
        "card",
        {},
        [
          "note",
          {},
          "First"
        ],
        [
          "note",
          {
            "title": "Two"
          },
          [
            "pre",
            {
              "language": "js"
            },
            [
              "code",
              {
                "class": "language-js"
              },
              "let a"
            ]
          ]
        ]
      ],
      [
        "card",
        {},
        [
          "template",
          {
            "name": "title"
          },
          "Title"
        ],
        [
          "template",
          {
            "name": "body"
          },
          [
            "note",
            {},
            "Second"
          ]
        ]
      ]
    ]
  ]
}
```

## HTML

```html
<blockquote>
  <card>
    <note>
      First
    </note>
    <note title="Two">
      <pre data-language="js"><code class="language-js">let a</code></pre>
    </note>
  </card>
  <card>
    <template name="title">
      Title
    </template>
    <template name="body">
      <note>
        Second
      </note>
    </template>
  </card>
</blockquote>
```

## Markdown

```md
> ::card
>   :::note
>   First
>   :::
>
>   :::note{title="Two"}
>   ```js
>   let a
>   ```
>   :::
> ::
>
> ::card
> #title
> Title
>
> #body
>   :::note
>   Second
>   :::
> ::
```

## Markdown HTML

```md
> <card>
>
> <note>
>
> First
>
> </note>
>
> <note title="Two">
>
> ```js
> let a
> ```
>
> </note>
>
> </card>
>
> <card>
>
> <template name="title">
>
> Title
>
> </template>
>
> <template name="body">
>
> <note>
>
> Second
>
> </note>
>
> </template>
>
> </card>
```
