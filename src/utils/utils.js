// A longer list of values to tick has a search box
export const MAX_WITHOUT_SEARCH = 10;

export function getHumanFriendlyTime(date) {
  if (!date) return "";
  let split = date.split("-");

  let hMonth = Number(split[1]) - 1;
  let hDate = Number(split[2].split(" ")[0]);
  let hTime = split[2].split(" ")[1].split(":");

  const givenDate = Date.UTC(
    split[0],
    hMonth,
    hDate,
    hTime[0],
    hTime[1],
    hTime[2]
  );
  // Make a fuzzy time
  let delta = Math.round((Date.now() - givenDate) / 1000);

  let minute = 60,
    hour = minute * 60,
    day = hour * 24;

  let fuzzy;

  if (delta < 30) {
    fuzzy = "just now";
  } else if (delta < minute) {
    fuzzy = delta + " seconds ago";
  } else if (delta < 2 * minute) {
    fuzzy = "a minute ago";
  } else if (delta < hour) {
    fuzzy = Math.floor(delta / minute) + " min ago";
  } else if (Math.floor(delta / hour) === 1) {
    fuzzy = "1 hr ago";
  } else if (delta < day) {
    fuzzy = Math.floor(delta / hour) + " hrs ago";
  } else if (delta < day * 2) {
    fuzzy = "yesterday " + hTime.join(":");
  } else {
    switch (hMonth) {
      case 0:
        hMonth = "Jan";
        break;
      case 1:
        hMonth = "Feb";
        break;
      case 2:
        hMonth = "Mar";
        break;
      case 3:
        hMonth = "Apr";
        break;
      case 4:
        hMonth = "May";
        break;
      case 5:
        hMonth = "Jun";
        break;
      case 6:
        hMonth = "Jul";
        break;
      case 7:
        hMonth = "Aug";
        break;
      case 8:
        hMonth = "Sep";
        break;
      case 9:
        hMonth = "Oct";
        break;
      case 10:
        hMonth = "Nov";
        break;
      case 11:
        hMonth = "Dec";
        break;
      default:
        hMonth = "";
        break;
    }
    fuzzy = hMonth + " " + hDate + " " + hTime.join(":");
  }
  return fuzzy;
}

/**
 * Parse timestamp into human-friendly date ISO8601-safe format
 * @param dateTime {string} - Expected ISO8601 input in UTC time: (i.e.) 2021-08-25T10:03:23Z
 * @returns {string} - (i.e.) '5 hrs ago'
 */
export function getHumanFriendlyTimeISO8601(dateTime) {
  return getHumanFriendlyTime(dateTime.replace("T", " ").replace("Z", ""));
}

export function getReadableTime(date) {
  // i.e. format 2021-08-03 19:37:08
  if (!date) return "";
  date = date.replace("T", " ").replace("Z", "");
  let split = date.split("-");

  let hMonth = Number(split[1]) - 1;
  let hDate = Number(split[2].split(" ")[0]);
  let hTime = split[2].split(" ")[1].split(":");

  return new Date(
    Date.UTC(split[0], hMonth, hDate, hTime[0], hTime[1], hTime[2])
  ).toLocaleString("en-US", { timeZoneName: "short" });
}

const toDate = (text) => new Date(`${text.replace(" ", "T").replace(/Z$/, "")}Z`);

function describeDuration(seconds) {
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return seconds % 60 ? `${minutes} min ${seconds % 60} s` : `${minutes} min`;
  return minutes % 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${Math.floor(minutes / 60)} h`;
}

/**
 * A time in few words, all times as the server sends them
 * @param at {string}
 * @param until {string} - Optional, for how long it took
 * @param start {string} - Optional, the start of the operation. The day is told only if it is another one
 * @returns {{ short: string, full: string }} - (i.e.) '9:31:24 AM · 2 s', and with the day and the time zone
 */
export function getShortTime(at, until = "", start = "") {
  if (!at) return { short: "", full: "" };
  const date = toDate(at);
  const isSameDay = start && toDate(start).toDateString() === date.toDateString();
  const seconds = until ? Math.round((toDate(until) - date) / 1000) : NaN;
  const day = isSameDay ? "" : `${date.toLocaleDateString("en-US", { month: "numeric", day: "numeric" })}, `;
  return {
    short: `${day}${date.toLocaleTimeString("en-US")}${seconds >= 0 ? ` · ${describeDuration(seconds)}` : ""}`,
    full: [at, until].filter(Boolean).map(getReadableTime).join(" to "),
  };
}

// The end of a list that is not shown in full: " and 3 more"
export const andMore = (all, shown) => (all > shown ? ` and ${all - shown} more` : "");

export function b64DecodeUnicode(str) {
  //https://stackoverflow.com/a/30106551
  if (str != null) {
    // An error check is needed in case the wrong codec (i.e. not UTF-8) was used at source
    try {
      return decodeURIComponent(
        window
          .atob(str)
          .split("")
          .map(function (c) {
            return "%" + ("00" + c.charCodeAt(0).toString(16)).slice(-2);
          })
          .join("")
      );
    } catch {
      return window.atob(str);
    }
  } else return "";
}

// Python reads a name from the disk as UTF-8, and each byte that is not UTF-8 as one of these characters. They become that byte again.
const LONE_BYTES = { start: 0xdc00, first: 0xdc80, last: 0xdcff };

// The way to a file, "folder/name", as a part of an address. encodeURIComponent() alone fails for a byte that is not UTF-8.
export function encodePath(path) {
  const { start, first, last } = LONE_BYTES;
  return [...path].map((letter) => {
    const code = letter.codePointAt(0);
    if (code >= first && code <= last) return `%${(code - start).toString(16)}`;
    return letter === "/" ? letter : encodeURIComponent(letter);
  }).join("");
}

export function cartesian(args) {
  // Remove empty arrays from the input
  const filteredArgs = args.filter(arr => arr.length > 0);
  if (!filteredArgs.length) return [];
  let r = [], max = filteredArgs.length - 1;
  
  function helper(arr, i) {
      for (const element of filteredArgs[i]) {
          let a = arr.slice(0);
          a.push(element);
          (i === max) ? r.push(a) : helper(a, i + 1);
      }
  }
  
  helper([], 0);
  return r;
}