// Writes what LR2's chart loader reads from each chart, as OpenLR2 reconstructs it, one JSON line a chart. The chart
// paths come on standard input. `openlr2.ts` copies the loader from the user's checkout into functions.inc and builds
// this file; no OpenLR2 code is kept here. Each chart is read in a process of its own, as the loader may crash on one.
//
// A line holds LR2's own numbers: lanes 0 (scratch) to 9 and 10 to 19, positions of 1920 a 4/4 measure, milliseconds.
//   notes, mines, hidden: [lane, position, time, position of the end, time of the end, mine value]
//   start: [position, time] of the first measure, which LR2 puts off by one when an object is at the very start
#include "windows.h"
#include "strclass.h"
#include "structure.h"
#include "LR2f.h"

#include <iostream>
#include <sys/wait.h>
#include <unistd.h>

int hBackImage = 0;
RANKING::RANKING() {}
NETWORK::NETWORK() {}
RAWSOUND::RAWSOUND() {}
RECORDING::RECORDING() {}
PLAYSCORE::PLAYSCORE() {}
int PLAYSCORE::InitJudgeQueue() { return 0; }
int PLAYSCORE::ResetJudgeQueue(int) { return 0; }
// Reached by the loader, but only for replays, sounds, images and the hash of the file.
int AddReplayData(REPLAY*, int, char, short) { return 0; }
int ApplySoundFX(AUDIO*, int, char) { return 0; }
CSTR GetRandomFile(CSTR, char) { return CSTR(); }
double GetTimeWrap() { return 0; }
bool IsFileExist(CSTR path) { return 0; }
int makeFileHash(LPCSTR, LPCSTR) { return 0; }
int FindAltImage(CSTR, CSTR, CSTR*) { return 0; }
int FindAltSound(CSTR, CSTR, CSTR*) { return 0; }
int LoadBmsResource(gameplay*, CSTR, AUDIO*, ConfigStruct*, BMSMETA*, char, char, char) { return 0; }

#include "functions.inc"

static std::string line;

static void add(double value) {
    char text[40];
    std::snprintf(text, sizeof text, "%.17g", value);
    line += std::isfinite(value) ? text : "null";
}

static void addNote(int lane, const NoteStruct& note) {
    if (line.back() == ']') line += ',';
    line += '[';
    for (double value : {double(lane), note.bmsTiming, note.realTiming, note.bmsTiming_ln, note.realTiming_ln}) {
        add(value);
        line += ',';
    }
    add(note.mine);
    line += ']';
}

static int dump(int index, const std::string& path) {
    game* g = new game();
    gameplay& play = g->gameplay;
    BMSMETA* meta = new BMSMETA();
    ParseBMSMETA(meta, CSTR(path.c_str()), 0);
    play.courseType = -1;
    InitGameplay(&play, &g->config.play);
    play.randomseed = 1;
    if (ParseBmsFile(&play, CSTR(path.c_str()), &g->audio, &g->config, meta, 0, 0) < 0) return 1;

    line = "{\"index\":" + std::to_string(index) + ",\"keymode\":" + std::to_string(meta->keymode) +
           ",\"totalNotes\":" + std::to_string(play.player[0].totalnotes) + ",\"start\":[";
    // The lines are in the order of time, which an extreme tempo can turn around.
    const LaneStruct& lines = play.bmsobj_line;
    const NoteStruct& first = *std::min_element(lines.notes, lines.notes + lines.count,
        [](const NoteStruct& a, const NoteStruct& b) { return a.bmsTiming < b.bmsTiming; });
    add(first.bmsTiming);
    line += ',';
    add(first.realTiming);
    for (const char* family : {"notes", "mines"}) {
        line += std::string("],\"") + family + "\":[";
        for (int lane = 0; lane < 20; lane++)
            for (int i = 0; i < play.bmsobj_note[lane].count; i++) {
                const NoteStruct& note = play.bmsobj_note[lane].notes[i];
                if ((note.mine > 0) == (*family == 'm')) addNote(lane, note);
            }
    }
    line += "],\"hidden\":[";
    for (int i = 0; i < play.bmsobj.count; i++) {
        const NoteStruct& note = play.bmsobj.notes[i];
        if (30 <= note.op && note.op < 50) addNote(note.op - 30, note);
    }
    line += "]}\n";
    return std::fwrite(line.data(), 1, line.size(), stdout) == line.size() && std::fflush(stdout) == 0 ? 0 : 1;
}

int main() {
    std::string path;
    for (int index = 0; std::getline(std::cin, path); index++) {
        const pid_t child = fork();
        if (child == 0) {
            alarm(10);
            std::_Exit(dump(index, path));  // without the destructors, which release resources never loaded
        }
        int status = 0;
        if (child < 0 || waitpid(child, &status, 0) < 0) return 1;
        if (status == 0) continue;
        std::printf("{\"index\":%d,\"error\":\"%s %d\"}\n", index, WIFSIGNALED(status) ? "signal" : "status",
                    WIFSIGNALED(status) ? WTERMSIG(status) : WEXITSTATUS(status));
        std::fflush(stdout);
    }
    return 0;
}
