// 完整文件名和复合后缀优先于普通扩展名，例如 package.json 和 index.d.ts。
function indexKinds(groups) {
  const index = new Map()
  for (const [kind, names] of Object.entries(groups)) {
    for (const name of names.split(' ')) index.set(name, kind)
  }
  return index
}

const filenames = indexKinds({
  package: 'package.json deno.json deno.jsonc composer.json cargo.toml go.mod go.work gemfile pipfile pyproject.toml setup.py setup.cfg pom.xml pubspec.yaml mix.exs package.swift podfile manifest.json',
  lock: 'package-lock.json npm-shrinkwrap.json pnpm-lock.yaml bun.lockb go.sum go.work.sum',
  git: '.gitignore .gitattributes .gitmodules .gitconfig .gitkeep .git-blame-ignore-revs .mailmap codeowners',
  docker: '.dockerignore',
  build: 'makefile gnumakefile cmakelists.txt justfile rakefile jenkinsfile vagrantfile procfile build.bazel workspace.bazel build.zig build.rs gradlew',
  config: '.editorconfig .npmrc .yarnrc .yarnrc.yml .pnpmfile.cjs .nvmrc .node-version .python-version .ruby-version .tool-versions .browserslistrc .babelrc .prettierignore .stylelintignore .envrc .htaccess .dockerconfigjson pnpm-workspace.yaml bunfig.toml vercel.json netlify.toml firebase.json turbo.json nx.json lerna.json',
  lint: '.eslintignore biome.json biome.jsonc',
  shell: '.profile .bashrc .bash_profile .zshrc .zprofile .zshenv',
  readme: 'readme readme.md readme.mdx readme.rst readme.txt contributing.md changelog.md',
  license: 'license license.md license.txt licence licence.md copying notice',
  agent: 'agents.md claude.md gemini.md skill.md copilot-instructions.md .cursorrules'
})

const extensions = indexKinds({
  presentation: 'ppt pptx ppsx odp',
  // 前端和模板
  js: 'js mjs cjs wxs',
  ts: 'ts mts cts',
  jsx: 'jsx',
  tsx: 'tsx',
  vue: 'vue',
  svelte: 'svelte',
  astro: 'astro',
  html: 'html htm xhtml ejs hbs handlebars pug nunjucks njk liquid twig jsp cshtml razor erb jinja jinja2 wxml axml',
  xml: 'xml xaml axaml xsl xslt xsd plist rss atom pom',
  style: 'css pcss postcss wxss acss',
  sass: 'sass scss',
  less: 'less',
  stylus: 'styl stylus',
  // 编程语言
  python: 'py pyw pyi pyx pxd pxi',
  notebook: 'ipynb',
  go: 'go',
  rust: 'rs',
  java: 'java',
  kotlin: 'kt kts',
  scala: 'scala sc',
  groovy: 'groovy gvy',
  c: 'c h',
  cpp: 'cc cpp cxx c++ hh hpp hxx h++ inl ipp tpp cppm ixx',
  csharp: 'cs csx',
  fsharp: 'fs fsi fsx',
  vb: 'vb vbs',
  swift: 'swift',
  objc: 'm mm',
  dart: 'dart',
  ruby: 'rb ru rake gemspec',
  php: 'php php3 php4 php5 php7 php8 phtml phps',
  lua: 'lua luau',
  perl: 'pl pm perl',
  r: 'r rmd rproj',
  julia: 'jl',
  zig: 'zig zon',
  elixir: 'ex exs',
  haskell: 'hs lhs',
  clojure: 'clj cljs cljc edn',
  solidity: 'sol',
  code: 'asm s nasm cu cuh d pas pp nim erl hrl ml mli lisp lsp scm v vhd vhdl sv svh gd glsl frag vert hlsl wgsl shader ada adb ads f f90 f95 cob hx elm pde ino',
  shell: 'sh bash zsh fish ksh csh cmd bat',
  powershell: 'ps1 psm1 psd1 ps1xml',
  // 数据、工程配置与构建产物
  json: 'json jsonc json5 jsonl ndjson geojson webmanifest map',
  yaml: 'yaml yml',
  toml: 'toml',
  config: 'ini cfg conf config properties prefs rc code-workspace',
  env: 'env',
  lock: 'lock lockb',
  build: 'mk mak cmake gradle sln slnx vcxproj csproj fsproj vbproj props targets bazel bzl sbt',
  docker: 'dockerfile containerfile',
  terraform: 'tf tfvars hcl',
  database: 'sql sqlite sqlite3 db db3 mdb accdb duckdb mysql pgsql psql prisma ddl dml',
  graphql: 'gql graphql graphqls',
  schema: 'proto avsc thrift xdr wsdl',
  diff: 'diff patch rej',
  log: 'log trace out',
  key: 'pem key crt cer csr der p12 pfx pub keystore jks',
  binary: 'exe dll so dylib lib obj o a node bin class pyc pyo pdb msi apk ipa deb rpm dmg appimage',
  wasm: 'wasm wat',
  archive: 'zip 7z rar tar gz tgz tbz tbz2 txz tzst bz2 xz zst jar war aar apk apks xapk whl vsix asar cbz cbr',
  // 文档与资源
  markdown: 'md mdx markdown mdown mkd',
  document: 'txt text rst adoc asciidoc tex rtf doc docx docm dotx dotm odt',
  pdf: 'pdf',
  table: 'csv tsv xls xlsx xlsm xlsb xltx xltm ods parquet',
  image: 'png jpg jpeg jpe jfif gif webp ico avif bmp tif tiff heic heif apng psd',
  vector: 'svg svgz ai eps fig sketch',
  font: 'ttf otf woff woff2 eot ttc',
  audio: 'mp3 wav flac ogg oga opus aac m4a m4b weba mid midi',
  video: 'mp4 webm mov avi mkv m4v mpeg mpg ogv'
})

function specialKind(name) {
  if (filenames.has(name)) return filenames.get(name)
  if (name.endsWith('.lock')) return 'lock'
  if (/^requirements(?:[-.].+)?\.txt$/.test(name)) return 'package'
  if (/^(?:dockerfile|containerfile)(?:\.|$)|^(?:docker-)?compose(?:\..+)?\.ya?ml$/.test(name)) return 'docker'
  if (/^\.env(?:\.|$)/.test(name)) return 'env'
  if (/^(?:tsconfig|jsconfig)(?:\..+)?\.jsonc?$/.test(name)) return 'tsconfig'
  if (/^vite\.config\./.test(name)) return 'vite'
  if (/^(?:vitest|jest|playwright|cypress|karma)\.config\./.test(name)) return 'test'
  if (/^(?:\.(?:eslint|prettier|stylelint)rc(?:\.|$)|(?:eslint|prettier|stylelint)\.config\.)/.test(name)) return 'lint'
  if (/^(?:(?:webpack|rollup|esbuild|rspack|parcel)\.config|gulpfile|gruntfile)\./.test(name)) return 'build'
  if (/\.d\.[cm]?ts$/.test(name)) return 'declaration'
  if (/(?:^|\.)(?:spec|test)\.[cm]?[jt]sx?$|_test\.(?:go|py|rs|rb)$|^test_.+\.py$/.test(name)) return 'test'
}

const genericKinds = new Set(['code', 'build', 'config', 'file'])

// 主题只提供打包时收录的资源名，工作区路径仅用作匹配键。
function lookup(table, key) {
  return Object.hasOwn(table, key) ? table[key] : undefined
}

export function resolveWorkspaceFileIcon(relativePath, theme) {
  const parts = relativePath.replaceAll('\\', '/').toLowerCase().split('/')
  const name = parts.pop()
  const special = specialKind(name)
  if (special && !genericKinds.has(special)) return { kind: special }

  const parent = parts.pop()
  if (parent === 'workflows' && parts.at(-1) === '.github' && /\.ya?ml$/.test(name)) {
    return { asset: theme.workflow }
  }
  const named = (parent && lookup(theme.names, parent + '/' + name)) || lookup(theme.names, name)
  if (named) return { asset: named }
  if (special) return { kind: special }
  if (/\.config\.(?:[cm]?[jt]s|json|ya?ml)$/.test(name)) return { kind: 'config' }

  // 从最长后缀开始，避免把 app.component.ts 当作普通 TypeScript。
  const dot = name.lastIndexOf('.')
  if (dot < 0) return { kind: 'file' }
  for (let i = name.indexOf('.'); i < dot; i = name.indexOf('.', i + 1)) {
    const asset = lookup(theme.extensions, name.slice(i + 1))
    if (asset) return { asset }
  }
  const extension = name.slice(dot + 1)
  const kind = extensions.get(extension) || 'file'
  const asset = lookup(theme.extensions, extension)
  if (asset && genericKinds.has(kind)) return { asset }

  // 私有格式不猜测含义，短扩展名直接作为标记。
  if (kind === 'file' && dot > 0 && /^[a-z][a-z0-9]{0,2}$/.test(extension)) {
    return { kind, label: extension.toUpperCase(), tone: 'slate' }
  }
  return { kind }
}
