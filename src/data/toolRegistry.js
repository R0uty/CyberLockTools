export const TOOL_CATALOG = [
  // Encoding & Decoding
  {
    category: 'Encoding & Decoding',
    iconName: 'RotateClockwiseIcon',
    title: 'ROT',
    description: 'Encode and decode ROT13, ROT47, and Caesar cipher text.'
  },
  {
    category: 'Encoding & Decoding',
    iconName: 'File01Icon',
    title: 'Base64',
    description: 'Encode and decode Base64 strings.'
  },
  {
    category: 'Encoding & Decoding',
    iconName: 'Link01Icon',
    title: 'URL Encoder',
    description: 'Encode and decode URLs.'
  },
  {
    category: 'Encoding & Decoding',
    iconName: 'HtmlFiveIcon',
    title: 'HTML Encoder',
    description: 'Encode text to HTML entities and decode HTML entities back to plain text.'
  },
  // Hashing & Tokens
  {
    category: 'Hashing & Tokens',
    iconName: 'HashtagIcon',
    title: 'Hash Generator',
    description: 'Generate MD5, SHA1, SHA256, and more hash algorithms.'
  },
  {
    category: 'Hashing & Tokens',
    iconName: 'LockIcon',
    title: 'JWT Debugger',
    description: 'Decode a token to read its header, claims and signature. It does not verify the signature.'
  },
  {
    category: 'Hashing & Tokens',
    iconName: 'Ticket01Icon',
    title: 'JWT Encoder',
    description: 'Create and verify JWT tokens with custom payload and signature.'
  },
  // Formatters & Converters
  {
    category: 'Formatters & Converters',
    iconName: 'FileScriptIcon',
    title: 'JSON Formatter',
    description: 'Format and validate JSON with proper indentation.'
  },
  {
    category: 'Formatters & Converters',
    iconName: 'File01Icon',
    title: 'YAML Formatter',
    description: 'Format YAML files and convert to JSON.'
  },
  {
    category: 'Formatters & Converters',
    iconName: 'DocumentCodeIcon',
    title: 'Markdown Preview',
    description: 'Convert and preview markdown with live rendering.'
  },
  {
    category: 'Formatters & Converters',
    iconName: 'Xml01Icon',
    title: 'XML Formatter',
    description: 'Format and validate XML with proper indentation.'
  },
  {
    category: 'Formatters & Converters',
    iconName: 'Database01Icon',
    title: 'SQL Formatter',
    description: 'Format and validate SQL queries with proper indentation.'
  },
  {
    category: 'Formatters & Converters',
    iconName: 'GridIcon',
    title: 'CSV Formatter',
    description: 'Parse, format, and convert CSV to/from JSON.'
  },
  {
    category: 'Formatters & Converters',
    iconName: 'IdeaIcon',
    title: 'Color Converter',
    description: 'Convert between HEX, RGB, HSL, and HSV color formats with live preview.'
  },
  {
    category: 'Formatters & Converters',
    iconName: 'CssFile02Icon',
    title: 'CSS Beautifier',
    description: 'Format, minify, and validate CSS with file size optimization analysis.'
  },
  {
    category: 'Formatters & Converters',
    iconName: 'BinaryCodeIcon',
    title: 'Number Base Converter',
    description: 'Convert numbers between binary, octal, decimal, and hexadecimal with prefix and bit-length output.'
  },
  // Generators
  {
    category: 'Generators',
    iconName: 'IdentityCardIcon',
    title: 'UUID Generator',
    description: 'Generate and validate UUID v1 and v4 identifiers.'
  },
  {
    category: 'Generators',
    iconName: 'PasswordValidationIcon',
    title: 'Password Generator',
    description: 'Generate secure passwords with customizable options and strength analysis.'
  },
  {
    category: 'Generators',
    iconName: 'MobileNavigator02Icon',
    title: 'QR Code Generator',
    description: 'Generate QR codes from text, URLs, and contact information.'
  },
  // Analyzers & Parsers
  {
    category: 'Analyzers & Parsers',
    iconName: 'Clock01Icon',
    title: 'Cron Parser',
    description: 'Build a cron expression, or read one in plain English.'
  },
  {
    category: 'Analyzers & Parsers',
    iconName: 'Search01Icon',
    title: 'Regex Tester',
    description: 'Test regex patterns with live matching and highlighting.'
  },
  {
    category: 'Analyzers & Parsers',
    iconName: 'ArrowDataTransferHorizontalIcon',
    title: 'Text / JSON Diff Viewer',
    description: 'Compare two versions of text or JSON side by side with normalized JSON formatting and line-by-line changes.'
  },
  {
    category: 'Analyzers & Parsers',
    iconName: 'GlobeIcon',
    title: 'HTTP Headers Parser',
    description: 'Parse raw HTTP request or response headers, detect duplicates, and review common security headers.'
  },
  {
    category: 'Analyzers & Parsers',
    iconName: 'Calendar01Icon',
    title: 'Timestamp Converter',
    description: 'Convert between Unix timestamps and human-readable dates.'
  },
  {
    category: 'Analyzers & Parsers',
    iconName: 'LockKeyIcon',
    title: 'CSP Generator & Analyzer',
    description: 'Build Content-Security-Policy headers, generate meta tags, and analyze pasted CSP strings for risky directives.'
  },
  {
    category: 'Analyzers & Parsers',
    iconName: 'GlobeIcon',
    title: 'CORS Analyzer',
    description: 'Analyze Access-Control-* response headers against a supplied origin, credential mode, and browser rules to spot risky or broken CORS policies.'
  },
  // Penetration Testing Tools
  {
    category: 'Penetration Testing',
    iconName: 'CommandLineIcon',
    title: 'Reverse Shell Generator',
    description: 'Commands that open a shell back to your own listener, for bash, Python, PHP, Perl, Ruby, netcat, socat, Java and PowerShell.'
  },
  {
    category: 'Penetration Testing',
    iconName: 'AiSecurity02Icon',
    title: 'XXE Generator',
    description: 'XML payloads that read files, make requests or call back to your own address.'
  },
  {
    category: 'Penetration Testing',
    iconName: 'Bug02Icon',
    title: 'XSS Generator',
    description: 'Script injection payloads by context: stored, reflected, DOM, SVG and filter bypass.'
  },
  {
    category: 'Penetration Testing',
    iconName: 'Database01Icon',
    title: 'SQL Injection Generator',
    description: 'Payloads by technique and database: union, true or false, delay, error and stacked queries.'
  },
  {
    category: 'Penetration Testing',
    iconName: 'DatabaseIcon',
    title: 'NoSQL Injection Generator',
    description: 'Injection probes for MongoDB, CouchDB, Elasticsearch and APIs that accept JSON filters.'
  },
  {
    category: 'Penetration Testing',
    iconName: 'CodeIcon',
    title: 'GraphQL Injection Generator',
    description: 'Queries that test schemas, access checks, batching and limits of a GraphQL API.'
  },
  {
    category: 'Penetration Testing',
    iconName: 'DocumentCodeIcon',
    title: 'SSTI Generator & Analyzer',
    description: 'Generate SSTI probes and analyze pasted outputs or error traces for Jinja2, Twig, Freemarker, Velocity, Smarty, Handlebars, and Liquid.'
  },
  {
    category: 'Penetration Testing',
    iconName: 'GitPullRequestIcon',
    title: 'HTTP Parameter Pollution Generator',
    description: 'Requests with repeated parameters, headers and cookies, and how common servers read them.'
  },
  {
    category: 'Penetration Testing',
    iconName: 'GlobeIcon',
    title: 'SSRF Generator',
    description: 'Addresses that test server-side requests: cloud metadata, internal services, filter bypass and callbacks.'
  },
  {
    category: 'Penetration Testing',
    iconName: 'ComputerTerminal01Icon',
    title: 'Command Injection Generator',
    description: 'Operating system command payloads for Linux and Windows, with delays, filter bypass and callbacks.'
  },
  {
    category: 'Penetration Testing',
    iconName: 'DatabaseIcon',
    title: 'LDAP Injection Generator',
    description: 'Payloads that change LDAP filters: login bypass, true or false tests and attribute checks.'
  },
  {
    category: 'Penetration Testing',
    iconName: 'Folder01Icon',
    title: 'Path Traversal Generator',
    description: 'Paths that try to leave the web folder, with encodings and common Linux and Windows files.'
  },
  {
    category: 'Analyzers & Parsers',
    iconName: 'CellularNetworkIcon',
    title: 'IP Subnet Calculator',
    description: 'Calculate subnet details from CIDR notation: network address, broadcast, subnet mask, usable hosts, and more.'
  },
  {
    category: 'Formatters & Converters',
    iconName: 'Filter01Icon',
    title: 'Text to DSL',
    description: 'Turn one command per line into formatted DSL blocks.'
  }
]

export const TOOL_COMPONENT_KEYS = {
  ROT: 'ROT',
  Base64: 'Base64',
  'URL Encoder': 'URLEncoder',
  'Hash Generator': 'HashGenerator',
  'Cron Parser': 'CronParser',
  'JWT Debugger': 'JWTDebugger',
  'JSON Formatter': 'JSONFormatter',
  'YAML Formatter': 'YAMLFormatter',
  'Markdown Preview': 'MarkdownPreview',
  'Regex Tester': 'RegexTester',
  'Text / JSON Diff Viewer': 'DiffViewer',
  'HTTP Headers Parser': 'HTTPHeadersParser',
  'XML Formatter': 'XMLFormatter',
  'SQL Formatter': 'SQLFormatter',
  'CSV Formatter': 'CSVFormatter',
  'UUID Generator': 'UUIDGenerator',
  'Timestamp Converter': 'TimestampConverter',
  'Password Generator': 'PasswordGenerator',
  'JWT Encoder': 'JWTEncoder',
  'QR Code Generator': 'QRCodeGenerator',
  'Color Converter': 'ColorConverter',
  'CSS Beautifier': 'CSSBeautifier',
  'HTML Encoder': 'HTMLEncoder',
  'CSP Generator & Analyzer': 'CSPGenerator',
  'CORS Analyzer': 'CORSAnalyzer',
  'Reverse Shell Generator': 'ReverseShellGenerator',
  'XXE Generator': 'XXEGenerator',
  'XSS Generator': 'XSSGenerator',
  'SQL Injection Generator': 'SQLInjectionGenerator',
  'NoSQL Injection Generator': 'NoSQLInjectionGenerator',
  'GraphQL Injection Generator': 'GraphQLInjectionGenerator',
  'SSTI Generator & Analyzer': 'SSTIGenerator',
  'HTTP Parameter Pollution Generator': 'HTTPParameterPollutionGenerator',
  'SSRF Generator': 'SSRFGenerator',
  'Command Injection Generator': 'CommandInjectionGenerator',
  'LDAP Injection Generator': 'LDAPInjectionGenerator',
  'Path Traversal Generator': 'PathTraversalGenerator',
  'Number Base Converter': 'NumberBaseConverter',
  'IP Subnet Calculator': 'SubnetCalculator',
  'Text to DSL': 'TextToDSL'
}

export function buildToolComponentsFromModules(moduleLoaders, toLazyComponent) {
  const componentLoaders = Object.fromEntries(
    Object.entries(moduleLoaders).map(([modulePath, moduleLoader]) => {
      const filename = modulePath.split('/').pop() || ''
      const componentName = filename.replace(/\.(jsx|js|tsx|ts)$/u, '')
      return [componentName, moduleLoader]
    })
  )

  return Object.fromEntries(
    Object.entries(TOOL_COMPONENT_KEYS).map(([toolTitle, componentName]) => {
      const moduleLoader = componentLoaders[componentName]

      if (!moduleLoader) {
        throw new Error(`Missing tool component module for "${toolTitle}" (${componentName}).`)
      }

      return [toolTitle, toLazyComponent(moduleLoader)]
    })
  )
}
