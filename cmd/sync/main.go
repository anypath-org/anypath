// Command sync adds a new folder between already paired Syncthing devices.
package main

import (
	"bytes"
	"encoding/json"
	"flag"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

var client = http.Client{Timeout: 10 * time.Second}
var addr = flag.String("address", "127.0.0.1:8384", "local Syncthing address")

func api(method, endpoint string, data, result any) {
	raw, err := json.Marshal(data)
	if err != nil {
		log.Fatal(err)
	}
	req, err := http.NewRequest(method, "http://"+*addr+"/rest/config/"+endpoint, bytes.NewReader(raw))
	if err != nil {
		log.Fatal(err)
	}
	req.Header.Set("X-API-Key", os.Getenv("ST_API_KEY"))
	req.Header.Set("Content-Type", "application/json")
	resp, err := client.Do(req)
	if err != nil {
		log.Fatal(err)
	}
	defer resp.Body.Close()
	if resp.StatusCode/100 != 2 {
		msg, _ := io.ReadAll(resp.Body)
		log.Fatalf("%s: %s", resp.Status, msg)
	}
	if result != nil {
		if err = json.NewDecoder(resp.Body).Decode(result); err != nil {
			log.Fatal(err)
		}
	}
}
func main() {
	id := flag.String("id", "", "shared folder ID")
	folder := flag.String("path", "", "absolute local path")
	mode := flag.String("mode", "", "sendonly, receiveonly or sendreceive")
	peers := flag.String("peers", "", "comma-separated device IDs")
	flag.Parse()
	if !regexp.MustCompile("^[A-Za-z0-9_-]+$").MatchString(*id) || !filepath.IsAbs(*folder) || os.Getenv("ST_API_KEY") == "" {
		log.Fatal("provide ST_API_KEY, -id and absolute -path")
	}
	switch *mode {
	case "sendonly", "receiveonly", "sendreceive":
	default:
		log.Fatal("invalid -mode")
	}
	var folders []struct{ ID string }
	api("GET", "folders", nil, &folders)
	for _, f := range folders {
		if f.ID == *id {
			log.Fatal("folder already exists; edit in Syncthing")
		}
	}
	var devices []struct{ DeviceID string }
	api("GET", "devices", nil, &devices)
	known := map[string]bool{}
	for _, d := range devices {
		known[d.DeviceID] = true
	}
	var obj map[string]any
	api("GET", "defaults/folder", nil, &obj)
	list, _ := obj["devices"].([]any)
	for _, peer := range strings.Split(*peers, ",") {
		if !known[peer] {
			log.Fatalf("pair device first: %s", peer)
		}
		list = append(list, map[string]string{"deviceID": peer})
	}
	obj["devices"] = list
	obj["id"] = *id
	obj["label"] = *id
	obj["type"] = *mode
	obj["path"] = *folder
	api("POST", "folders", obj, nil)
	log.Println("created", *id, *mode)
}
