// Package language translates what the programs print and mail. Chinese text
// in the code is the key; other languages look it up in texts.go. Answers to
// the interface stay Chinese: it translates them for whoever reads them
// (openspec/changes/english-interface).
package language

import (
	"fmt"
	"io"
	"os"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
)

// English reports whether the command line speaks English: the system
// language is set, and is not Chinese.
var English = sync.OnceValue(func() bool { return fromEnv(os.Getenv) })

// Code names that language, for the programs started from a command line.
func Code() string {
	if English() {
		return "en"
	}
	return "zh"
}

func fromEnv(get func(string) string) bool {
	for _, name := range []string{"LC_ALL", "LC_MESSAGES", "LANG"} {
		v := strings.ToLower(get(name))
		if v == "" {
			continue
		}
		// C names no language: texts stay as written.
		base, _, _ := strings.Cut(v, ".")
		return base != "c" && base != "posix" && !strings.HasPrefix(base, "zh")
	}
	return false
}

// Accepts reports whether an Accept-Language header asks for a language
// other than Chinese first.
func Accepts(header string) bool {
	best, english := 0.0, false
	for _, part := range strings.Split(header, ",") {
		tag, rest, _ := strings.Cut(strings.TrimSpace(part), ";")
		q := 1.0
		if v, ok := strings.CutPrefix(strings.TrimSpace(rest), "q="); ok {
			q, _ = strconv.ParseFloat(v, 64)
		}
		if tag = strings.ToLower(tag); tag != "" && tag != "*" && q > best {
			best, english = q, !strings.HasPrefix(tag, "zh")
		}
	}
	return english
}

// T formats a text in the language of the command line. Errors and texts
// among the values are translated too.
func T(format string, a ...any) string { return in(English(), format, a...) }

func in(english bool, format string, a ...any) string {
	if english {
		if s, ok := texts[format]; ok {
			format = s
		}
		values := make([]any, len(a))
		for i, v := range a {
			switch v := v.(type) {
			case error:
				values[i] = translate(v.Error())
			case string:
				values[i] = translate(v)
			default:
				values[i] = v
			}
		}
		a = values
	}
	if len(a) == 0 {
		return format
	}
	return fmt.Sprintf(format, a...)
}

// Say translates a finished message, such as an error.
func Say(message string) string {
	if !English() {
		return message
	}
	return translate(message)
}

func Fprint(w io.Writer, text string)              { fmt.Fprint(w, T(text)) }
func Fprintln(w io.Writer, text string)            { fmt.Fprintln(w, T(text)) }
func Fprintf(w io.Writer, format string, a ...any) { fmt.Fprint(w, T(format, a...)) }

var (
	verb    = regexp.MustCompile(`%(?:\[(\d)\])?[a-z]`)
	chinese = regexp.MustCompile(`\p{Han}`)
)

type pattern struct {
	match *regexp.Regexp
	text  string
}

var patterns = sync.OnceValue(func() []pattern {
	var keys []string
	for k := range texts {
		if verb.MatchString(k) {
			keys = append(keys, k)
		}
	}
	// More fixed text first, so that a general sentence does not win.
	sort.Slice(keys, func(i, j int) bool {
		return len(keys[i]) > len(keys[j]) || len(keys[i]) == len(keys[j]) && keys[i] < keys[j]
	})
	var out []pattern
	for _, k := range keys {
		parts := verb.Split(k, -1)
		for i := range parts {
			parts[i] = regexp.QuoteMeta(parts[i])
		}
		out = append(out, pattern{regexp.MustCompile(`(?s)^` + strings.Join(parts, `(.*?)`) + `$`), texts[k]})
	}
	return out
})

func translate(message string) string {
	if !chinese.MatchString(message) {
		return message
	}
	if s, ok := texts[message]; ok {
		return s
	}
	for _, p := range patterns() {
		m := p.match.FindStringSubmatch(message)
		if m == nil {
			continue
		}
		n := 0
		return verb.ReplaceAllStringFunc(p.text, func(v string) string {
			n++
			at := n
			if i := verb.FindStringSubmatch(v)[1]; i != "" {
				at, _ = strconv.Atoi(i)
			}
			return translate(m[at])
		})
	}
	return message
}
