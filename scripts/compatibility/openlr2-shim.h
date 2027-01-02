// Stand-ins for the Windows, Visual C++ and DxLib names that OpenLR2's headers and chart loader use. Written for this
// comparison; nothing here comes from those libraries or from OpenLR2.
#pragma once
#include <algorithm>
#include <cctype>
#include <climits>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <strings.h>
#ifdef __APPLE__
#include <malloc/malloc.h>
#define _msize malloc_size
#else
#include <malloc.h>
#define _msize malloc_usable_size
#endif

using std::abs;
using std::max;
using std::min;

typedef unsigned char byte;
typedef unsigned long DWORD;
typedef const char* LPCSTR;
typedef void *HANDLE, *HWND, *HDC, *HMIDIIN, *HGDIOBJ, *HBITMAP, *PAVISTREAM, *PAVIFILE;
typedef struct WSAData {} WSADATA;
typedef struct tagBITMAPINFOHEADER {} BITMAPINFOHEADER;
struct COMPVARS {};
struct CRITICAL_SECTION {};
struct FILETIME {};
union LARGE_INTEGER { long long QuadPart; };
struct sqlite3;
struct sqlite3_stmt;
class TiXmlDocument;
#define CALLBACK

#define _stricmp strcasecmp
#define _vsnprintf vsnprintf
inline char* mapText(char* text, int (*map)(int)) {
    for (char* at = text; *at; at++) *at = static_cast<char>(map(static_cast<unsigned char>(*at)));
    return text;
}
inline char* _strupr(char* text) { return mapText(text, std::toupper); }
inline char* _strlwr(char* text) { return mapText(text, std::tolower); }

// `long` has 32 bits on Windows, and atol stops at its limits.
inline int readLong(const char* text) {
    return static_cast<int>(std::min<long>(std::max<long>(std::strtol(text, nullptr, 10), INT_MIN), INT_MAX));
}
#define atol readLong

// Windows opens a file as text: CR LF is one LF, and Ctrl-Z ends the file.
inline FILE* openText(const char* path, const char*) {
    FILE* file = std::fopen(path, "rb");
    if (file == nullptr) return nullptr;
    static std::string text;
    text.clear();
    for (int c = std::getc(file); c != EOF && c != 0x1a; c = std::getc(file)) {
        if (c == '\n' && !text.empty() && text.back() == '\r') text.pop_back();
        text += static_cast<char>(c);
    }
    std::fclose(file);
    if (text.empty()) text = "\n";
    return fmemopen(&text[0], text.size(), "rb");
}
#define fopen openText

// GetRand answers 0, so every #RANDOM draws 1.
#define INERT(name) template <class... A> inline int name(A&&...) { return 0; }
INERT(ErrorLogAdd) INERT(ErrorLogFmtAdd) INERT(GetRand) INERT(SRand)
INERT(LoadGraph) INERT(DeleteGraph) INERT(printfDx) INERT(DrawGraph) INERT(ScreenFlip) INERT(ClsDrawScreen) INERT(clsDx) INERT(ProcessMessage)
#undef INERT
