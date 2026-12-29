package app.resonance.drive;

import java.nio.*;
import java.nio.charset.*;
import java.util.*;
import java.util.regex.*;

// One sheet, one or more sibling audio files. INDEX 00 stays with the preceding track.
final class Cue {
    static final class Cut {
        int number;
        long frame=-1;
        String artist="", title="";
    }
    static final class Disc {
        String name;
        final List<Cut> cuts=new ArrayList<>();
    }
    final List<Disc> files=new ArrayList<>();
    String artist="",album="";
    static final Pattern FILE=Pattern.compile("(?i)^(.+)\\s+(WAVE|FLAC|MP3|AIFF|BINARY)$");

    static String decode(byte[] bytes) {
        if(bytes.length>=2 && ((bytes[0]==-1&&bytes[1]==-2)||(bytes[0]==-2&&bytes[1]==-1)))
            return new String(bytes, StandardCharsets.UTF_16);
        try{return StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(bytes)).toString().replace("\ufeff","");}
        catch(CharacterCodingException ex){
            String gb=new String(bytes,Charset.forName("GB18030"));
            String big=new String(bytes,Charset.forName("Big5"));
            return score(big)>score(gb)?big:gb;
        }
    }
    private static int score(String s){
        int n=0;
        for(int i=0;i<s.length();i++){
            char ch=s.charAt(i);
            if(ch==0xfffd)n-=10;
            if("我的你是有不一個来來了着在愛夢想無牛仔唱片音樂專輯會風與時這還誰讓".indexOf(ch)>=0)n++;
        }
        return n;
    }
    static String unquote(String s){
        return s.length()>1&&s.startsWith("\"")&&s.endsWith("\"")?s.substring(1,s.length()-1):s;
    }
    static Cue parse(byte[] data){
        Cue cue=new Cue();
        Disc disc=null;
        Cut cut=null;
        Set<String> used=new HashSet<>();
        for(String raw:decode(data).split("[\\r\\n]+")){
            String[] tok=raw.trim().split("\\s+",2);
            if(tok.length<2)continue;
            String arg=unquote(tok[1].trim());
            switch(tok[0].toUpperCase(Locale.ROOT)){
                case "FILE":
                    Matcher m=FILE.matcher(tok[1].trim());
                    if(!m.matches())throw new IllegalArgumentException();
                    String name=unquote(m.group(1).trim());
                    if(name.isEmpty()||name.contains("/")||name.contains("\\")||name.contains(":")||!used.add(name.toLowerCase(Locale.ROOT)))throw new IllegalArgumentException();
                    disc=new Disc();disc.name=name;cue.files.add(disc);cut=null;
                    break;
                case "TRACK":
                    String[] tr=arg.split("\\s+");
                    if(disc==null||tr.length!=2||!tr[1].equalsIgnoreCase("AUDIO"))throw new IllegalArgumentException();
                    int number=Integer.parseInt(tr[0]);
                    if(number<1||number>999||cut!=null&&cut.number>=number)throw new IllegalArgumentException();
                    cut=new Cut(); cut.number=number;disc.cuts.add(cut);
                    break;
                case "PERFORMER":
                    if(cut==null)cue.artist=arg;else cut.artist=arg;break;
                case "TITLE":
                    if(cut==null)cue.album=arg;else cut.title=arg;break;
                case "INDEX":
                    String[] ix=arg.split("\\s+");
                    if(Integer.parseInt(ix[0])!=1)break;
                    if(cut==null||cut.frame>=0||ix.length!=2)throw new IllegalArgumentException();
                    String[] t=ix[1].split(":",-1);
                    if(t.length!=3)throw new IllegalArgumentException();
                    int mm=Integer.parseInt(t[0]),ss=Integer.parseInt(t[1]),ff=Integer.parseInt(t[2]);
                    if(mm<0||mm>9999||ss<0||ss>=60||ff<0||ff>=75)throw new IllegalArgumentException();
                    cut.frame=(mm*60L+ss)*75+ff;
                    break;
            }
        }
        if(cue.files.isEmpty())throw new IllegalArgumentException();
        for(Disc d:cue.files){
            if(d.cuts.isEmpty())throw new IllegalArgumentException();
            long prev=-1;
            for(Cut c:d.cuts){
                if(c.frame<=prev)throw new IllegalArgumentException();
                prev=c.frame;
            }
        }
        return cue;
    }
}
