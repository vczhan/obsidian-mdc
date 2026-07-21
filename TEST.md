1. Syntax Highlighting in Code Blocks

```js
export default {
  name: 'MyComponent',
  // ...
}
```

2. Line Highlighting in Code Blocks

```js{4}
export default {
  data () {
    return {
      msg: 'Highlighted!'
    }
  }
}
```

Single line {4}
Line ranges {5-8}
Multiple single lines {4,7,9}
Line ranges and single lines {4,7-13,16,23-27,40}

3. Highlighting by using comment

```js
export default {
  data () {
    return {
      msg: 'Highlighted!' // [!code highlight]
    }
  }
}
```

4. Focus in Code Blocks

```js
export default {
  data () {
    return {
      msg: 'Focused!' // [!code focus]
    }
  }
}
```

5. Colored Diffs in Code Blocks

```js
export default {
  data () {
    return {
      msg: 'Removed' // [!code --]
      msg: 'Added' // [!code ++]
    }
  }
}
```

6. Errors and Warnings in Code Blocks

```js
export default {
  data () {
    return {
      msg: 'Error', // [!code error]
      msg: 'Warning' // [!code warning]
    }
  }
}
```

7. Line Numbers

```ts
// line-numbers is disabled by default
const line2 = 'This is line 2'
const line3 = 'This is line 3'
```

```ts:line-numbers
// line-numbers is enabled
const line2 = 'This is line 2'
const line3 = 'This is line 3'
```

```ts:line-numbers=2
// line-numbers is enabled and start from 2
const line3 = 'This is line 3'
const line4 = 'This is line 4'
```

8. Code Groups

::: code-group

```js [config.js]
/**
 * @type {import('vitepress').UserConfig}
 */
const config = {
  // ...
}

export default config
```

```ts [config.ts]
import type { UserConfig } from 'vitepress'

const config: UserConfig = {
  // ...
}

export default config
```

:::

9. Code Tree

::code-tree{defaultValue="server/api/test.ts"}
```ts [server/api/test.ts]
import { defineHandler } from "nitro"

export default defineHandler(() => {
  return { message: "Hello Nitro!" }
})
```
```ts [nitro.config.ts]
import { defineConfig } from "nitro"

export default defineConfig({
  serverDir: "./server",
})
```
```ts [vite.config.ts]
import { defineConfig } from "vite"
import { nitro } from "nitro/vite"

export default defineConfig({
  plugins: [nitro()],
})
```
::

10. CodeCollapse

::code-collapse

```css [main.css]
@import "tailwindcss";
@import "@nuxt/ui";
```

::