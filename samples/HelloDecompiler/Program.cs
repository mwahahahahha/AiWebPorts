using System.Text;
using System.Text.Json;

namespace HelloDecompiler;

/// <summary>A tiny greeting contract used to showcase interface decompilation.</summary>
public interface IGreeter
{
    string Prefix { get; }
    event EventHandler<string>? Greeted;
    string Greet(string name);
}

/// <summary>Primary-constructor class with a property, event, operators and an iterator.</summary>
public sealed class Greeter(string prefix) : IGreeter
{
    public string Prefix { get; } = prefix;

    public event EventHandler<string>? Greeted;

    public string Greet(string name)
    {
        var message = $"{Prefix}, {name}!";
        Greeted?.Invoke(this, message);
        return message;
    }

    public static int Add(int a, int b) => a + b;

    public static IEnumerable<int> Evens(int max)
    {
        for (int i = 0; i <= max; i += 2)
            yield return i;
    }

    public static Greeter operator +(Greeter left, string suffix) => new(left.Prefix + suffix);

    public override string ToString() => $"{nameof(Greeter)}({Prefix})";
}

public enum Mood
{
    Calm,
    Happy,
    Curious
}

public record Person(string Name, int Age);

public readonly record struct Point(double X, double Y)
{
    public double Length => Math.Sqrt(X * X + Y * Y);
}

public delegate bool NumberPredicate(int value);

public static class NumberExtensions
{
    public static bool IsEven(this int value) => value % 2 == 0;
}

[AttributeUsage(AttributeTargets.Class | AttributeTargets.Method)]
public sealed class DemoAttribute(string title) : Attribute
{
    public string Title { get; } = title;
}

public static class Calculator
{
    public static async Task<int> SumSlowlyAsync(IEnumerable<int> values, int delayMs = 5)
    {
        int sum = 0;
        foreach (var value in values)
        {
            await Task.Delay(delayMs);
            sum += value;
        }
        return sum;
    }

    public static string Describe(Mood mood) => mood switch
    {
        Mood.Calm => "Taking it easy.",
        Mood.Happy => "Feeling great!",
        Mood.Curious => "Wanting to know more.",
        _ => "Unknown"
    };
}

[Demo("ILSpy Web Port sample assembly")]
public static class Program
{
    public static void Main(string[] args)
    {
        var greeter = new Greeter("Hello");
        greeter.Greeted += (_, message) => Console.WriteLine("Event: " + message);
        Console.WriteLine(greeter.Greet(args.Length > 0 ? args[0] : "World"));

        var doc = new { Name = "ILSpy", Version = 11, Items = new[] { 1, 2, 3 } };
        Console.WriteLine(JsonSerializer.Serialize(doc));

        var builder = new StringBuilder();
        foreach (var number in Greeter.Evens(6))
            builder.Append(number).Append(' ');
        Console.WriteLine(builder.ToString().TrimEnd());

        Console.WriteLine(Calculator.Describe(Mood.Curious));
        Console.WriteLine(Greeter.Add(20, 22));
        Console.WriteLine(new Point(3, 4).Length);
        Console.WriteLine(new Person("Ada", 36));
        Console.WriteLine(4.IsEven());

        var stream = typeof(Program).Assembly.GetManifestResourceStream("HelloDecompiler.Resources.greeting.txt");
        if (stream != null)
        {
            using var reader = new StreamReader(stream);
            Console.WriteLine(reader.ReadToEnd());
        }
    }
}
