export const TOOL_GUIDES = [
  {
    id: 'nmap',
    name: 'Nmap',
    category: 'network recon',
    description: 'Network scanner for discovering open ports, service versions, and common exposure paths before deeper testing.',
    warning: 'Fast or full scans can upset fragile devices. Agree on times and speed first.',
    examples: [
      'nmap -sV target.example',
      'nmap -sC -sV -p- target.example'
    ]
  },
  {
    id: 'ffuf',
    name: 'ffuf',
    category: 'web recon',
    description: 'Fast fuzzing tool for directories, files, virtual hosts, and parameter discovery with wordlists.',
    warning: 'Set a rate limit with -rate on live systems.',
    examples: [
      'ffuf -u https://target.example/FUZZ -w /path/to/wordlist.txt',
      'ffuf -u https://target.example -H "Host: FUZZ.target.example" -w /path/to/subdomains.txt'
    ]
  },
  {
    id: 'gobuster',
    name: 'Gobuster',
    category: 'web recon',
    description: 'Fast brute-force tool for discovering directories, files, DNS subdomains, and virtual hosts with wordlists.',
    examples: [
      'gobuster dir -u https://target.example -w /path/to/wordlist.txt',
      'gobuster vhost -u https://target.example -w /path/to/subdomains.txt --append-domain'
    ]
  },
  {
    id: 'feroxbuster',
    name: 'feroxbuster',
    category: 'web recon',
    description: 'Content discovery scanner for recursive enumeration of hidden paths and files across web applications.',
    examples: [
      'feroxbuster -u https://target.example -w /path/to/wordlist.txt',
      'feroxbuster -u https://target.example --depth 2 -x php,txt,bak'
    ]
  },
  {
    id: 'subfinder',
    name: 'subfinder and httpx',
    category: 'web recon',
    description: 'subfinder collects subdomains from public sources, and httpx shows which of them answer and what they run.',
    examples: [
      'subfinder -d target.example -silent',
      'subfinder -d target.example -silent | httpx -status-code -title -tech-detect'
    ]
  },
  {
    id: 'arjun',
    name: 'Arjun',
    category: 'web recon',
    description: 'Finds hidden GET, POST and JSON parameters on an endpoint.',
    examples: [
      'arjun -u https://target.example/search',
      'arjun -u https://target.example/api/items -m JSON'
    ]
  },
  {
    id: 'burp-suite',
    name: 'Burp Suite',
    category: 'web testing',
    description: 'Web security proxy for intercepting traffic, repeating requests, and validating behavior changes in controlled tests.',
    copyEnabled: false,
    examples: [
      'Proxy browser traffic through Burp and send one request to Repeater',
      'Modify one parameter per request in Repeater and compare status/body changes'
    ]
  },
  {
    id: 'burp-suite-repeater',
    name: 'Burp Suite Repeater',
    category: 'web testing',
    description: 'Burp module focused on replaying and modifying captured requests one variable at a time.',
    copyEnabled: false,
    examples: [
      'Capture baseline request, send to Repeater, change id=1 to id=2',
      'Replay with different tokens and compare authorization responses'
    ]
  },
  {
    id: 'nikto',
    name: 'Nikto',
    category: 'web testing',
    description: 'Web server scanner for identifying common misconfigurations, outdated software, and known risky files.',
    warning: 'Sends thousands of requests and shows up in every log. Agree on it first.',
    examples: [
      'nikto -h https://target.example',
      'nikto -h target.example -p 80,443 -ssl'
    ]
  },
  {
    id: 'sqlmap',
    name: 'sqlmap',
    category: 'web testing',
    description: 'Automated SQL injection testing tool for validating injectable parameters in authorized targets.',
    warning: '--batch answers every question for you. Leave the level and risk low on live systems, and do not dump tables.',
    examples: [
      'sqlmap -u "https://target.example/item?id=1"',
      'sqlmap -r request.txt --batch'
    ]
  },
  {
    id: 'nuclei',
    name: 'Nuclei',
    category: 'web testing',
    description: 'Template-based scanner for detecting known exposures and misconfigurations using curated checks.',
    warning: 'Some templates change data or cause load. Keep the default limits and leave out the dos and intrusive tags.',
    examples: [
      'nuclei -u https://target.example',
      'nuclei -u https://target.example -tags cve,misconfig'
    ]
  },
  {
    id: 'curl',
    name: 'curl',
    category: 'request validation',
    description: 'Terminal HTTP client for minimal, reproducible request/response testing and evidence collection.',
    examples: [
      'curl -i "https://target.example/api/items?id=1"',
      'curl -i -X POST "https://target.example/login" -d "user=test&pass=test"'
    ]
  },
  {
    id: 'enum4linux-ng',
    name: 'enum4linux-ng',
    category: 'smb enumeration',
    description: 'SMB-focused enumeration utility for users, shares, domain policy, and host metadata.',
    examples: [
      'enum4linux-ng -A target.example',
      'enum4linux-ng -A -u guest -p "" target.example'
    ]
  },
  {
    id: 'netexec',
    name: 'NetExec',
    category: 'smb enumeration',
    description: 'Checks accounts, shares and settings across many Windows hosts. It replaces CrackMapExec, which is no longer maintained.',
    warning: 'Repeated wrong passwords can lock accounts. Know the lockout rules before you run it.',
    examples: [
      'nxc smb target.example -u {USER} -p {PASSWORD} --shares',
      'nxc smb target.example -u {USER} -p {PASSWORD} --pass-pol'
    ]
  },
  {
    id: 'smbclient',
    name: 'smbclient',
    category: 'smb enumeration',
    description: 'Command-line SMB client for listing shares and validating readable or writable access.',
    examples: [
      'smbclient -L //target.example -N',
      'smbclient //target.example/public -N'
    ]
  },
  {
    id: 'snmpwalk',
    name: 'snmpwalk',
    category: 'network enumeration',
    description: 'SNMP query utility to extract device and service information when community strings are exposed.',
    examples: [
      'snmpwalk -v2c -c public target.example',
      'snmpwalk -v2c -c public target.example 1.3.6.1.2.1.1'
    ]
  },
  {
    id: 'ldapsearch',
    name: 'ldapsearch',
    category: 'directory services',
    description: 'LDAP query tool for enumerating directory entries, users, groups, and service structure.',
    examples: [
      'ldapsearch -x -H ldap://target.example -b "dc=example,dc=local"',
      'ldapsearch -x -H ldap://target.example -D "cn=admin,dc=example,dc=local" -W -b "dc=example,dc=local"'
    ]
  },
  {
    id: 'hashcat',
    name: 'hashcat',
    category: 'password testing',
    description: 'Tests hashes and signed tokens against wordlists, on your own machine.',
    examples: [
      'hashcat --identify hashes.txt',
      'hashcat -m 16500 token.txt /path/to/wordlist.txt'
    ]
  },
  {
    id: 'postman',
    name: 'Postman',
    category: 'api testing',
    description: 'API client for building repeatable request collections and validating auth/input behavior quickly.',
    examples: [
      'Create a saved request collection for one endpoint and duplicate test cases',
      'Run collection with environment variables to compare role-based responses'
    ]
  },
  {
    id: 'browser-devtools',
    name: 'Browser DevTools',
    category: 'browser analysis',
    description: 'Built-in browser inspector for request tracing, client-side behavior checks, and debugging front-end logic.',
    examples: [
      'Open Network tab, submit one action, inspect request headers and response body',
      'Use Console + Sources tabs to trace client-side validation and API calls'
    ]
  }
]

export const TOOL_GUIDE_CATEGORY_ORDER = ['all', ...new Set(TOOL_GUIDES.map((tool) => tool.category))]
