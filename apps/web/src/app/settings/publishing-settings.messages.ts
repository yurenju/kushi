import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

/** 發布 on the settings page: where notes are published, and how. */
export const publishingSettingsMessages = defineMessages("publishing-settings", {
  heading: { about: "Heading of a section: publishing notes to a website", en: "Publishing" },
  save: { about: "Button of a dialog", en: "Save" },
  notSet: { about: "In place of a setting’s value, where there is none", en: "Not set yet" },
  setUp: { about: "At the right of a setting that is not set yet: opens a dialog", en: "Set…" },
  exampleTitle: { about: "Stands for an article’s title in an example", en: "My article" },
  example: {
    about: "Under a rule for a path or an address. {example} is what it gives",
    en: "For example {example}",
  },

  where: { about: "Name of a setting: the GitHub repo and branch", en: "Where to publish" },
  whereAbout: {
    about: "Under that name",
    en: "Articles and their images are written into this GitHub repo. The website updates itself from there.",
  },
  repo: { about: "Label of a box: a repo on GitHub", en: "GitHub repo" },
  repoAbout: { about: "Under that box", en: "Written as owner/name." },
  repoWrong: {
    about: "Problem under that box",
    en: "Write it as owner/name, as in the repo’s address.",
  },
  branch: { about: "Label of a box: the repo’s branch", en: "Branch" },
  branchWrong: { about: "Problem under that box", en: "This can’t be the name of a branch." },
  onBranch: { about: "Under the repo’s name. {branch} is a branch’s name", en: "Branch {branch}" },

  token: { about: "Name of a setting", en: "GitHub token" },
  tokenAbout: {
    about: "Under that name",
    en: "Lets your Kushi server write to this one repo. It’s kept on the server and never shown again.",
  },
  tokenSet: { about: "In place of the token, which is never shown", en: "Set" },
  tokenExpires: { about: "Under that. {date} is a day", en: "Expires {date}" },
  tokenExpired: {
    about: "Problem under the token. {date} is a day",
    en: "Expired {date}. Set a new one.",
  },
  tokenElsewhere: {
    about:
      "Problem under the token: the repo in the settings was changed. {repo} is the one the token is for",
    en: "This token is for {repo}. Set one for the repo above.",
  },
  tokenUnknown: {
    about: "Problem under the token",
    en: "Can’t ask the Kushi server about the token now.",
  },
  repoFirst: {
    about: "In place of the token, which needs the repo",
    en: "Set where to publish first",
  },
  replace: { about: "At the right of the token: opens a dialog", en: "Replace…" },
  tokenTitle: { about: "Title of a dialog. {repo} is owner/name", en: "GitHub token for {repo}" },
  tokenHow: {
    about: "In that dialog. <link> opens GitHub’s page for a new token",
    en: "<link>Create a token on GitHub</link>, then paste it here. On that page:",
  },
  tokenRepo: {
    about:
      "A step. “Repository access” and “Only select repositories” are as on GitHub, in English. {repo} is owner/name",
    en: "Under “Repository access”, choose “Only select repositories”, then {repo}.",
  },
  tokenPermission: {
    about: "A step. The words in quotes are as on GitHub, in English",
    en: "Under “Permissions”, “Contents” is “Read and write”. Nothing else is needed.",
  },
  tokenBox: { about: "Label of the box to paste the token in", en: "Token" },
  tokenChecked: {
    about: "Under that box",
    en: "Kushi asks GitHub whether it can write to the repo before storing it.",
  },
  checking: { about: "On the dialog’s button while GitHub is asked", en: "Checking…" },
  notStored: {
    about: "After the reason why a token was not stored",
    en: "The token wasn’t stored.",
  },
  notDeleted: {
    about: "After the reason why the token was not deleted from the server",
    en: "The token wasn’t deleted.",
  },
  noAnswer: { about: "Reason why a token was not stored", en: "The Kushi server didn’t answer." },
  deleteToken: { about: "Button of that dialog", en: "Delete token" },

  place: {
    about: "Name of a setting: the rule for the path of an article’s file",
    en: "Article location",
  },
  placeAbout: {
    about: "Under that name",
    en: "Where the file goes in the repo. Each article has a folder of its own, with its images in “assets”.",
  },
  address: { about: "Name of a setting: the rule for an article’s web address", en: "Address" },
  addressAbout: {
    about: "Under that name",
    en: "Only used to show, copy and keep the article’s address. It doesn’t change the website.",
  },
  variables: {
    about:
      "Under a box for a rule. {date}, {year} and {name} are typed as they are there; they are given as text with braces",
    en: "{date} and {year} are the day it’s published, {name} is the English name.",
  },
  ruleEmpty: { about: "Problem under a box for a rule", en: "This can’t be empty." },
  ruleNoName: {
    about: "Problem under the rule for an article’s place. {name} is {name} with its braces",
    en: "One of the folders needs {name}, so that each article has its own.",
  },
  ruleVariable: {
    about: "Problem under a rule. {variables} are those it can have, with their braces",
    en: "Only {variables} can be used here.",
  },
  rulePath: {
    about: "Problem under the rule for an article’s place",
    en: "Write a path inside the repo, as folder/file.md.",
  },
  ruleAddress: {
    about: "Problem under the rule for an address",
    en: "Write a whole address, starting with https://.",
  },

  properties: {
    about: "Name of a setting: what is at the top of every article’s file",
    en: "Properties of every article",
  },
  propertiesAbout: {
    about: "Under that name",
    en: "Written into the file. The note’s other properties stay private.",
  },
  addProperty: { about: "Button under the list, and title of its dialog’s", en: "Add property…" },
  addTitle: { about: "Title of a dialog", en: "Add property" },
  changeTitle: { about: "Title of a dialog", en: "Change property" },
  deleteProperty: { about: "Button of that dialog", en: "Delete property" },
  name: { about: "Label of a box: a property’s name", en: "Name" },
  kushis: {
    about: "Problem under that box: the name is one Kushi uses",
    en: "Kushi uses this name itself. Choose another.",
  },
  nameTaken: { about: "Problem under that box", en: "There’s already a property with this name." },
  source: { about: "Above three choices", en: "Where its value comes from" },
  auto: { about: "A choice: the value of a property is filled in", en: "Filled in" },
  autoAbout: { about: "Under that choice", en: "By the same rule every time. You aren’t asked." },
  autoIs: {
    about: "What a property gets, in the list. {value} is a value or a rule",
    en: "Filled in: {value}",
  },
  typed: { about: "A choice", en: "Typed when publishing" },
  typedAbout: { about: "Under that choice", en: "In a box on the publish screen." },
  choice: { about: "A choice", en: "Chosen when publishing" },
  choiceAbout: { about: "Under that choice", en: "From the options you set here." },
  choiceIs: {
    about: "What a property gets, in the list. {options} are the options",
    en: "Chosen when publishing: {options}",
  },
  value: { about: "Label of a box: the value filled in", en: "Value" },
  start: { about: "Label of a box: what is typed there to start with", en: "Starts as" },
  valueAbout: {
    about:
      "Under that box. {title}, {date}, {year} and {name} are typed as they are there, braces included",
    en: "Can have {title}, {date}, {year} and {name}. If the note has this property, its value is used instead.",
  },
  optional: { about: "A checkbox", en: "May be left empty" },
  optionalAbout: { about: "Under that checkbox", en: "Left empty, the property isn’t written." },
  options: { about: "Above the list of options", en: "Options" },
  first: { about: "Beside the first option", en: "Chosen at first" },
  remove: {
    about: "aria-label of the button beside an option. {option} is the option",
    en: "Remove {option}",
  },
  newOption: { about: "Label and placeholder of a box", en: "New option" },
  add: { about: "Button beside that box", en: "Add" },
  list: { about: "A checkbox", en: "Write as a list" },
  listAbout: {
    about: "Under that checkbox",
    en: "Only if the website wants a list for this property.",
  },
  inFile: { about: "Above how the property will be written", en: "In the file" },
});
