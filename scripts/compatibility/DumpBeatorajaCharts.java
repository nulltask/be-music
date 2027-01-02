import bms.model.BMSDecoder;
import bms.model.BMSModel;
import bms.model.BMSONDecoder;
import bms.model.ChartDecoder;
import bms.model.ChartInformation;
import bms.model.LongNote;
import bms.model.MineNote;
import bms.model.Note;
import bms.model.TimeLine;
import java.io.BufferedReader;
import java.io.FileOutputStream;
import java.io.FileDescriptor;
import java.io.InputStreamReader;
import java.io.PrintStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

/**
 * Decodes charts with beatoraja's own parser (jbms-parser) and writes what it read, one JSON line per chart.
 *
 * Standard input has one absolute chart path per line; each output line starts with the index of its path, since the
 * charts are decoded in parallel. Every #RANDOM draws 1. Run by compare-beatoraja.ts.
 */
public class DumpBeatorajaCharts {
  /** More draws than any chart asks for. */
  private static final int RANDOM_DRAWS = 65536;

  public static void main(String[] args) throws Exception {
    PrintStream out = new PrintStream(new FileOutputStream(FileDescriptor.out), false, StandardCharsets.UTF_8);
    // The parser prints to standard output, which carries the results here.
    System.setOut(System.err);
    int threads = Integer.parseInt(args[0]);
    ExecutorService pool = Executors.newFixedThreadPool(threads);
    BufferedReader in = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8));
    int index = 0;
    for (String line = in.readLine(); line != null; line = in.readLine()) {
      int chart = index++;
      Path path = Path.of(line);
      pool.execute(() -> {
        String json;
        try {
          json = dump(chart, path);
        } catch (Throwable error) {
          json = "{\"index\":" + chart + ",\"error\":" + quote(error.toString()) + "}";
        }
        synchronized (out) {
          out.println(json);
          out.flush();
        }
      });
    }
    pool.shutdown();
    pool.awaitTermination(1, TimeUnit.HOURS);
  }

  private static String dump(int index, Path path) {
    int[] randoms = new int[RANDOM_DRAWS];
    Arrays.fill(randoms, 1);
    ChartDecoder decoder =
        path.toString().toLowerCase().endsWith(".bmson")
            ? new BMSONDecoder(BMSModel.LNTYPE_LONGNOTE)
            : new BMSDecoder(BMSModel.LNTYPE_LONGNOTE);
    BMSModel model = decoder.decode(new ChartInformation(path, BMSModel.LNTYPE_LONGNOTE, randoms));
    if (model == null) {
      return "{\"index\":" + index + ",\"error\":\"refused\"}";
    }
    StringBuilder notes = new StringBuilder();
    StringBuilder mines = new StringBuilder();
    StringBuilder hidden = new StringBuilder();
    int stops = 0;
    for (TimeLine timeline : model.getAllTimeLines()) {
      for (int lane = 0; lane < model.getMode().key; lane++) {
        Note note = timeline.getNote(lane);
        if (note instanceof LongNote longNote) {
          if (!longNote.isEnd() && longNote.getPair() != null) {
            LongNote end = longNote.getPair();
            // An undefined kind is played as the player's LN option says, which is LN here.
            int kind = longNote.getType() == LongNote.TYPE_UNDEFINED ? LongNote.TYPE_LONGNOTE : longNote.getType();
            append(notes, lane, timeline, "," + end.getSection() * 4 + "," + end.getMicroTime() + "," + kind);
          }
        } else if (note instanceof MineNote mine) {
          append(mines, lane, timeline, "," + mine.getDamage());
        } else if (note != null) {
          append(notes, lane, timeline, "");
        }
        if (timeline.getHiddenNote(lane) != null) {
          append(hidden, lane, timeline, "");
        }
      }
      if (timeline.getMicroStop() != 0) {
        stops++;
      }
    }
    return "{\"index\":" + index + ",\"mode\":" + quote(model.getMode().name()) + ",\"totalNotes\":"
        + model.getTotalNotes() + ",\"stops\":" + stops + ",\"notes\":[" + notes + "],\"mines\":[" + mines
        + "],\"hidden\":[" + hidden + "]}";
  }

  /** Appends `[lane, beat, timeUs, ...rest]`; a section is four beats. */
  private static void append(StringBuilder rows, int lane, TimeLine timeline, String rest) {
    if (rows.length() > 0) {
      rows.append(',');
    }
    rows.append('[').append(lane).append(',').append(timeline.getSection() * 4).append(',')
        .append(timeline.getMicroTime()).append(rest).append(']');
  }

  private static String quote(String text) {
    StringBuilder quoted = new StringBuilder("\"");
    for (char c : text.toCharArray()) {
      if (c == '"' || c == '\\') {
        quoted.append('\\').append(c);
      } else if (c < 0x20) {
        quoted.append(String.format("\\u%04x", (int) c));
      } else {
        quoted.append(c);
      }
    }
    return quoted.append('"').toString();
  }
}
